using System;
using System.Threading;

namespace EduPos.Print
{
    /// <summary>One copy per Windows user. A second start asks the first one to show its window and leaves.</summary>
    sealed class Instance : IDisposable
    {
        readonly Mutex mutex;
        readonly EventWaitHandle show, quit;
        bool owned;

        public Instance()
        {
            // A developer's copy lives next to the installed one.
            var name = @"Local\" + AppPaths.Id + (AppPaths.IsPortable ? "-" + Math.Abs(AppPaths.Portable.ToLowerInvariant().GetHashCode()) : "");
            mutex = new Mutex(false, name);
            show = new EventWaitHandle(false, EventResetMode.AutoReset, name + "Show");
            quit = new EventWaitHandle(false, EventResetMode.AutoReset, name + "Quit");
        }

        public bool Acquire(TimeSpan wait)
        {
            try { owned = mutex.WaitOne(wait); }
            // The other copy ended without saying goodbye.
            catch (AbandonedMutexException) { owned = true; }
            if (owned) quit.Reset();
            return owned;
        }

        public void AskToShow() { show.Set(); }

        /// <summary>Asks the running copy to end and waits for it.</summary>
        public bool AskToQuit()
        {
            if (Acquire(TimeSpan.Zero)) return true;
            quit.Set();
            return Acquire(TimeSpan.FromSeconds(20));
        }

        public void Listen(Action onShow, Action onQuit)
        {
            new Thread(() =>
            {
                var signals = new WaitHandle[] { show, quit };
                while (WaitHandle.WaitAny(signals) == 0) onShow();
                onQuit();
            }) { IsBackground = true, Name = "signals" }.Start();
        }

        /// <summary>On the thread that acquired it.</summary>
        public void Release()
        {
            if (!owned) return;
            owned = false;
            mutex.ReleaseMutex();
        }

        public void Dispose() { Release(); }
    }
}

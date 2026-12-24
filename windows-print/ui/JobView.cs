using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Globalization;
using System.Linq;

namespace EduPos.Print.Ui
{
    /// <summary>A document as the journal shows it.</summary>
    sealed class JobView : INotifyPropertyChanged
    {
        public event PropertyChangedEventHandler PropertyChanged;

        public string Id { get; private set; }
        public string Title { get; private set; }
        public string Details { get; private set; }
        public string Note { get; private set; }
        public string When { get; private set; }
        public string ActionText { get; private set; }
        public JobState State { get; private set; }

        public JobView(Job job) { Show(job); }

        void Show(Job job)
        {
            Id = job.Id;
            State = job.State;
            Title = job.Title + " · " + job.Place;
            var state = job.State == JobState.Queued ? "в очереди" : job.State == JobState.Printing ? "печатается…"
                : job.State == JobState.Waiting ? "ждёт принтер" : null;
            Details = string.Join(" · ", new[] { job.Waiter, job.Amount, state }.Where(part => !string.IsNullOrEmpty(part)));
            Note = string.IsNullOrEmpty(job.Note) ? null : job.Note;
            When = job.Time.Date == DateTime.Today ? job.Time.ToString("HH:mm") : job.Time.ToString("d MMM, HH:mm", new CultureInfo("ru-RU"));
            ActionText = job.State == JobState.Failed ? "Повторить" : job.State == JobState.Waiting ? "Отменить" : null;
        }

        void Update(Job job)
        {
            var before = new[] { Title, Details, Note, When, ActionText, State.ToString() };
            Show(job);
            if (before.SequenceEqual(new[] { Title, Details, Note, When, ActionText, State.ToString() })) return;
            var changed = PropertyChanged;
            if (changed != null) changed(this, new PropertyChangedEventArgs(null));
        }

        /// <summary>Changes only the rows that differ, so the list keeps its scroll position.</summary>
        public static void Sync(ObservableCollection<JobView> rows, List<Job> jobs)
        {
            for (var i = 0; i < jobs.Count; i++)
            {
                var at = i;
                while (at < rows.Count && rows[at].Id != jobs[i].Id) at++;
                if (at == rows.Count) rows.Insert(i, new JobView(jobs[i]));
                else
                {
                    if (at != i) rows.Move(at, i);
                    rows[i].Update(jobs[i]);
                }
            }
            while (rows.Count > jobs.Count) rows.RemoveAt(rows.Count - 1);
        }
    }
}

using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Printing;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace EduPos.Print
{
    /// <summary>What Windows knows about a printer now.</summary>
    sealed class PrinterState
    {
        public bool Exists;
        /// <summary>Windows holds everything sent to it: switched off, unplugged or paused.</summary>
        public bool Holds;
        /// <summary>What is wrong, for the staff; null — nothing.</summary>
        public string Problem;
        /// <summary>«Microsoft Print to PDF» and the like: they ask for a file name in a window nobody will see.</summary>
        public bool ToFile;
        /// <summary>The fax of Windows: it opens a window instead of printing.</summary>
        public bool Fax;
        /// <summary>How many documents wait in its queue.</summary>
        public int Waiting;
    }

    /// <summary>How a document ended: a file instead of paper, a problem, or neither — it is printed.</summary>
    sealed class Delivery
    {
        public string File;
        public string Problem;
    }

    enum JobProgress { Printing, Gone, Cancelled, Trouble }

    /// <summary>Printers of this computer through the Windows print spooler.</summary>
    static class Printers
    {
        static readonly Regex Receipt = new Regex(
            @"\b(pos|receipt|чек|xp-?\d|xprinter|tm-|epson t|80mm|58mm|pos-?80|pos-?58|80c|58c|rongta|rp-?\d|gprinter|gp-|sam4s|bixolon|srp|star tsp|citizen ct|sewoo|zywell|hprt|атол|штрих)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        public static List<string> Names()
        {
            try
            {
                return PrinterSettings.InstalledPrinters.Cast<string>().OrderBy(name => name, StringComparer.CurrentCultureIgnoreCase).ToList();
            }
            catch (Exception error)
            {
                // The spooler service is stopped.
                Log.Error("printers", error);
                return new List<string>();
            }
        }

        /// <summary>The printer whose name tells it prints receipts, when there is exactly one.</summary>
        public static string GuessReceipt()
        {
            var found = Names().Where(name => Receipt.IsMatch(name)).ToList();
            return found.Count == 1 ? found[0] : null;
        }

        public static PrinterState State(string printer)
        {
            var info = Read(printer);
            if (info == null) return new PrinterState { Problem = "Принтер не найден в Windows" };
            var status = info.Value.Status;
            var offline = (info.Value.Attributes & 0x400) != 0 || (status & 0x80) != 0 || (status & 0x1000) != 0;
            var paused = (status & 0x1) != 0;
            return new PrinterState
            {
                Exists = true,
                Holds = offline || paused,
                Problem = offline ? "Принтер выключен или не подключён" : paused ? "Печать на принтере приостановлена в Windows" : Trouble(status),
                ToFile = AsksForFile(info.Value.PortName),
                Fax = info.Value.PortName != null && info.Value.PortName.StartsWith("SHRFAX", StringComparison.OrdinalIgnoreCase),
                Waiting = (int)info.Value.Jobs,
            };
        }

        /// <summary>
        /// A printer with an address in the network that does not answer; null — it answers, or nobody knows its address. Windows
        /// itself finds out only from a document that does not come out.
        /// </summary>
        public static string Unreachable(string printer)
        {
            var info = Read(printer);
            if (info == null || string.IsNullOrEmpty(info.Value.PortName)) return null;
            try
            {
                using (var port = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Print\Monitors\Standard TCP/IP Port\Ports\" + info.Value.PortName))
                {
                    if (port == null) return null;
                    var address = port.GetValue("HostName") as string;
                    if (string.IsNullOrEmpty(address)) address = port.GetValue("IPAddress") as string;
                    if (string.IsNullOrEmpty(address)) return null;
                    var number = port.GetValue("PortNumber") as int? ?? 9100;
                    return Answers(address) || Opens(address, number) ? null : "Принтер выключен или не подключён";
                }
            }
            catch (Exception error)
            {
                Log.Error("address of the printer", error);
                return null;
            }
        }

        static bool Answers(string address)
        {
            try { using (var ping = new Ping()) return ping.Send(address, 1000).Status == IPStatus.Success; }
            catch (PingException) { return false; }
        }

        /// <summary>For a network that keeps silent about pings.</summary>
        static bool Opens(string address, int port)
        {
            try { using (var client = new TcpClient()) return client.ConnectAsync(address, port).Wait(1500); }
            catch (AggregateException) { return false; }
        }

        static bool AsksForFile(string port)
        {
            return port != null && (port.StartsWith("PORTPROMPT", StringComparison.OrdinalIgnoreCase) || port.StartsWith("FILE:", StringComparison.OrdinalIgnoreCase));
        }

        static string Trouble(uint status)
        {
            if ((status & 0x10) != 0) return "В принтере закончилась бумага";
            if ((status & 0x400000) != 0) return "Открыта крышка принтера";
            if ((status & 0x8) != 0) return "В принтере застряла бумага";
            if ((status & 0x40) != 0) return "Проверьте бумагу в принтере";
            if ((status & 0x100000) != 0) return "Принтер ждёт вмешательства";
            if ((status & 0x2) != 0) return "Принтер сообщает об ошибке";
            return null;
        }

        /// <summary>
        /// Hands the document to Windows. Its name is unique, so the job is found in the queue afterwards.
        /// Returns the file for a printer that prints to files, otherwise null.
        /// </summary>
        public static string Print(ReceiptDocument receipt, Settings settings, string jobName)
        {
            var printer = settings.Printer;
            using (var job = new PrintDocument())
            {
                job.PrinterSettings.PrinterName = printer;
                if (!job.PrinterSettings.IsValid) throw new InvalidOperationException("Принтер «" + printer + "» не найден");
                // The standard controller has no window with «Печать страницы 1».
                job.PrintController = new StandardPrintController();
                job.DocumentName = jobName;
                job.OriginAtMargins = false;
                job.DefaultPageSettings.Landscape = false;
                job.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);

                string file = null;
                var info = Read(printer);
                if (info != null && AsksForFile(info.Value.PortName))
                {
                    file = FileFor(receipt.Title, info.Value.DriverName);
                    job.PrinterSettings.PrintToFile = true;
                    job.PrinterSettings.PrintFileName = file;
                }

                if (settings.Length == "content") FitPaper(job, receipt, settings);

                ReceiptLayout layout = null;
                var row = 0;
                try
                {
                    job.PrintPage += (sender, page) =>
                    {
                        // Hundredths of an inch into 1/96: the area the printer can reach.
                        var area = page.PageSettings.PrintableArea;
                        float reach = area.Width * 0.96f, height = area.Height * 0.96f;
                        var roll = Math.Min(PaperWidth(settings), reach);
                        ReceiptLayout.UsePixels(page.Graphics);
                        if (layout == null) layout = new ReceiptLayout(page.Graphics, roll, receipt);
                        // An office printer gets the receipt in the middle of the sheet.
                        row = layout.Draw(page.Graphics, row, (reach - roll) / 2, height);
                        page.HasMorePages = row >= 0;
                    };
                    job.Print();
                }
                finally
                {
                    if (layout != null) layout.Dispose();
                }
                return file;
            }
        }

        /// <summary>The width the printer can print on, in 1/96 of an inch; the usual roll when it does not tell.</summary>
        public static float Reach(string printer)
        {
            try
            {
                var settings = new PrinterSettings { PrinterName = printer };
                if (settings.IsValid) return settings.DefaultPageSettings.PrintableArea.Width * 0.96f;
            }
            catch (Exception error)
            {
                Log.Error("printable area", error);
            }
            return 72 / 25.4f * 96;
        }

        /// <summary>A roll of 80 mm unless the settings say 58; the printer's own reach limits both.</summary>
        public static float PaperWidth(Settings settings)
        {
            return (settings.Paper == "58" ? 58 : 80) / 25.4f * 96;
        }

        static void FitPaper(PrintDocument job, ReceiptDocument receipt, Settings settings)
        {
            using (var graphics = job.PrinterSettings.CreateMeasurementGraphics(job.DefaultPageSettings))
            {
                var page = job.DefaultPageSettings;
                ReceiptLayout.UsePixels(graphics);
                using (var layout = new ReceiptLayout(graphics, Math.Min(PaperWidth(settings), page.PrintableArea.Width * 0.96f), receipt))
                {
                    var margins = Math.Max(0, page.PaperSize.Height - page.PrintableArea.Height);
                    // Some rows may measure a little higher on the page itself.
                    var height = (int)Math.Ceiling(layout.Height / 0.96f + margins + 8);
                    page.PaperSize = new PaperSize("EDU POS", page.PaperSize.Width, Math.Max(height, 200));
                }
            }
        }

        static string FileFor(string title, string driver)
        {
            var folder = Path.Combine(AppPaths.Folder(Environment.SpecialFolder.MyDocuments), "EDU POS", "Чеки");
            Directory.CreateDirectory(folder);
            var name = string.Concat((title ?? "Чек").Split(Path.GetInvalidFileNameChars()));
            var extension = (driver ?? "").IndexOf("XPS", StringComparison.OrdinalIgnoreCase) >= 0 ? ".oxps" : ".pdf";
            return Path.Combine(folder, DateTime.Now.ToString("yyyy-MM-dd HH-mm-ss ") + name + extension);
        }

        /// <summary>Where the document is in the printer's queue; <paramref name="problem"/> says why it stands still.</summary>
        public static JobProgress Progress(string printer, string jobName, out string problem)
        {
            problem = null;
            var job = FindJob(printer, jobName);
            // The printer itself is gone from Windows: its queue went with it.
            if (job == null) return State(printer).Exists ? JobProgress.Gone : JobProgress.Cancelled;
            var status = job.Value.Status;
            if ((status & (0x4 | 0x100)) != 0) return JobProgress.Cancelled;
            if ((status & (0x80 | 0x1000 | 0x2000)) != 0) return JobProgress.Gone;
            var state = State(printer);
            if ((status & 0x40) != 0) problem = "В принтере закончилась бумага";
            else if ((status & 0x20) != 0) problem = "Принтер выключен или не подключён";
            else if ((status & 0x400) != 0) problem = state.Problem ?? "Принтер ждёт вмешательства";
            else if ((status & 0x1) != 0) problem = "Документ приостановлен в очереди Windows";
            else if ((status & (0x2 | 0x200)) != 0) problem = state.Problem ?? "Принтер не принял документ";
            else problem = state.Problem;
            return problem == null ? JobProgress.Printing : JobProgress.Trouble;
        }

        /// <summary>Takes the document out of the queue: it will not come out later by surprise.</summary>
        public static void Cancel(string printer, string jobName)
        {
            var job = FindJob(printer, jobName);
            if (job == null) return;
            IntPtr handle;
            if (!OpenPrinter(printer, out handle, IntPtr.Zero)) return;
            try { SetJob(handle, job.Value.JobId, 0, IntPtr.Zero, 5); }
            finally { ClosePrinter(handle); }
        }

        /// <summary>Takes every document out of the queue: one that is stuck keeps all the others from coming out.</summary>
        public static void Clear(string printer)
        {
            IntPtr handle;
            if (!OpenPrinter(printer, out handle, IntPtr.Zero)) return;
            try { foreach (var job in Jobs(handle)) SetJob(handle, job.JobId, 0, IntPtr.Zero, 5); }
            finally { ClosePrinter(handle); }
        }

        static PRINTER_INFO_2? Read(string printer)
        {
            IntPtr handle;
            if (string.IsNullOrEmpty(printer) || !OpenPrinter(printer, out handle, IntPtr.Zero)) return null;
            try
            {
                int needed;
                GetPrinter(handle, 2, IntPtr.Zero, 0, out needed);
                if (needed <= 0) return null;
                var memory = Marshal.AllocHGlobal(needed);
                try
                {
                    if (!GetPrinter(handle, 2, memory, needed, out needed)) return null;
                    return (PRINTER_INFO_2)Marshal.PtrToStructure(memory, typeof(PRINTER_INFO_2));
                }
                finally
                {
                    Marshal.FreeHGlobal(memory);
                }
            }
            finally
            {
                ClosePrinter(handle);
            }
        }

        static JOB_INFO_1? FindJob(string printer, string jobName)
        {
            IntPtr handle;
            if (!OpenPrinter(printer, out handle, IntPtr.Zero)) return null;
            try
            {
                foreach (var job in Jobs(handle)) if (job.Document == jobName) return job;
                return null;
            }
            finally
            {
                ClosePrinter(handle);
            }
        }

        static List<JOB_INFO_1> Jobs(IntPtr handle)
        {
            var jobs = new List<JOB_INFO_1>();
            int needed, count;
            EnumJobs(handle, 0, 500, 1, IntPtr.Zero, 0, out needed, out count);
            if (needed <= 0) return jobs;
            // Room for documents that come between the two questions.
            var room = needed + 8192;
            var memory = Marshal.AllocHGlobal(room);
            try
            {
                if (!EnumJobs(handle, 0, 500, 1, memory, room, out needed, out count)) return jobs;
                var size = Marshal.SizeOf(typeof(JOB_INFO_1));
                for (var i = 0; i < count; i++) jobs.Add((JOB_INFO_1)Marshal.PtrToStructure(IntPtr.Add(memory, i * size), typeof(JOB_INFO_1)));
                return jobs;
            }
            finally
            {
                Marshal.FreeHGlobal(memory);
            }
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct PRINTER_INFO_2
        {
            public string ServerName, PrinterName, ShareName, PortName, DriverName, Comment, Location;
            public IntPtr DevMode;
            public string SepFile, PrintProcessor, Datatype, Parameters;
            public IntPtr SecurityDescriptor;
            public uint Attributes, Priority, DefaultPriority, StartTime, UntilTime, Status, Jobs, AveragePPM;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct JOB_INFO_1
        {
            public int JobId;
            public string PrinterName, MachineName, UserName, Document, Datatype, StatusText;
            public uint Status, Priority, Position, TotalPages, PagesPrinted;
            public ushort Year, Month, DayOfWeek, Day, Hour, Minute, Second, Milliseconds;
        }

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool OpenPrinter(string name, out IntPtr handle, IntPtr defaults);
        [DllImport("winspool.drv", SetLastError = true)]
        static extern bool ClosePrinter(IntPtr handle);
        [DllImport("winspool.drv", CharSet = CharSet.Unicode, EntryPoint = "GetPrinterW", SetLastError = true)]
        static extern bool GetPrinter(IntPtr handle, int level, IntPtr memory, int size, out int needed);
        [DllImport("winspool.drv", CharSet = CharSet.Unicode, EntryPoint = "EnumJobsW", SetLastError = true)]
        static extern bool EnumJobs(IntPtr handle, int first, int count, int level, IntPtr memory, int size, out int needed, out int returned);
        [DllImport("winspool.drv", CharSet = CharSet.Unicode, EntryPoint = "SetJobW", SetLastError = true)]
        static extern bool SetJob(IntPtr handle, int job, int level, IntPtr memory, int command);
    }
}

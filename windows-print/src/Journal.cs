using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace EduPos.Print
{
    enum JobState { Queued, Printing, Waiting, Printed, Failed }

    /// <summary>One document of the journal. Changed only under the lock of <see cref="Station"/>.</summary>
    sealed class Job
    {
        public string Id { get; set; }
        public string Title { get; set; }
        public string Place { get; set; }
        public string Waiter { get; set; }
        public string Amount { get; set; }
        /// <summary>When its state last changed, UTC in ISO 8601.</summary>
        public string At { get; set; }
        public JobState State { get; set; }
        /// <summary>Why it waits or failed, or what the staff should know about a printed one.</summary>
        public string Note { get; set; }
        /// <summary>The server gave the request to this computer: printing it again needs no new permission.</summary>
        public bool Taken { get; set; }
        /// <summary>The server knows it is printed and has told the waiter.</summary>
        public bool Reported { get; set; }

        /// <summary>The staff asked to take the waiting document out of the printer's queue.</summary>
        internal volatile bool CancelAsked;

        [System.Web.Script.Serialization.ScriptIgnore]
        public DateTime Time { get { DateTime at; return DateTime.TryParse(At, null, System.Globalization.DateTimeStyles.RoundtripKind, out at) ? at.ToLocalTime() : DateTime.MinValue; } }

        public static Job From(PrintRequest request)
        {
            var place = request.OrderSource == "delivery" ? "Доставка" : request.OrderSource == "pickup" ? "Самовывоз"
                : "Стол " + request.TableNumber.ToString("0.##");
            return new Job
            {
                Id = request.Id,
                Title = (request.Type == "preliminary" ? "Счёт " : "Чек ") + ShortNumber(request.OrderNumber),
                Place = place,
                Waiter = request.WaiterName ?? "",
                Amount = Money(request.Amount),
                At = DateTime.UtcNow.ToString("o"),
                State = JobState.Queued,
            };
        }

        /// <summary>№000006 → №6.</summary>
        static string ShortNumber(string number)
        {
            number = number ?? "";
            var digits = number.Length;
            while (digits > 0 && char.IsDigit(number[digits - 1])) digits--;
            var value = number.Substring(digits).TrimStart('0');
            return number.Substring(0, digits) + (value.Length == 0 && digits < number.Length ? "0" : value);
        }

        static string Money(string amount)
        {
            decimal value;
            if (!decimal.TryParse(amount, System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out value)) return "";
            return value.ToString(value == decimal.Truncate(value) ? "#,0" : "#,0.00", new System.Globalization.CultureInfo("ru-RU")) + " с";
        }
    }

    /// <summary>The documents of the last days on disk: after a power cut the program knows what it did not finish.</summary>
    static class Journal
    {
        const int Size = 300;

        static string FilePath { get { return Path.Combine(AppPaths.Data, "journal.json"); } }

        public static List<Job> Load()
        {
            try
            {
                if (File.Exists(FilePath)) return Json.Read<List<Job>>(File.ReadAllText(FilePath, Encoding.UTF8)) ?? new List<Job>();
            }
            catch (Exception error)
            {
                Log.Error("journal.json", error);
            }
            return new List<Job>();
        }

        /// <summary>Newest first.</summary>
        public static void Save(List<Job> jobs)
        {
            try
            {
                SafeFile.Write(FilePath, Json.Write(jobs.Take(Size)));
            }
            catch (Exception error)
            {
                Log.Error("journal.json", error);
            }
        }

        public static void Trim(List<Job> jobs)
        {
            if (jobs.Count > Size) jobs.RemoveRange(Size, jobs.Count - Size);
        }
    }
}

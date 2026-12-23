using System.Web.Script.Serialization;

namespace EduPos.Print
{
    /// <summary>JSON by the serializer that is part of .NET Framework: the program stays one file.</summary>
    static class Json
    {
        static JavaScriptSerializer Serializer()
        {
            // A logo in a receipt is up to 500 KB of picture.
            return new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024, RecursionLimit = 32 };
        }

        public static T Read<T>(string text) { return Serializer().Deserialize<T>(text); }

        public static object Read(string text) { return Serializer().DeserializeObject(text); }

        public static T Convert<T>(object value) { return Serializer().ConvertToType<T>(value); }

        public static string Write(object value) { return Serializer().Serialize(value); }
    }
}

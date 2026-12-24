namespace EduPos.Print
{
    /// <summary>
    /// The receipt as the server composed it, from top to bottom. The program only draws it, so a new line in the receipt
    /// needs no new version of the program; a block it does not know is skipped. Sizes are 1/96 of an inch.
    /// </summary>
    sealed class ReceiptDocument
    {
        public string Title { get; set; }
        public ReceiptBlock[] Blocks { get; set; }
        /// <summary>Printed all the same, but the staff should know: the fiscal register refused, for one.</summary>
        public string Warning { get; set; }

        /// <summary>A slip that shows the printer works, laid out as a receipt.</summary>
        public static ReceiptDocument Test(string cafe, string register, string printer, string time)
        {
            return new ReceiptDocument
            {
                Title = "Пробная печать",
                Blocks = new[]
                {
                    Center(string.IsNullOrWhiteSpace(cafe) ? "EDU POS" : cafe, 21, true),
                    Center("Пробная печать", 15, true),
                    Center(time, 12, false),
                    Line("dash"),
                    new ReceiptBlock
                    {
                        Kind = "items",
                        Head = new[] { "Наименование", "Кол-во", "Цена", "Сумма" },
                        Rows = new object[]
                        {
                            Item("Лагман", "2", "250 с", "500 с"),
                            Item("Чай чёрный с лимоном · 0,5\u00A0л", "1", "80 с", "80 с"),
                        },
                    },
                    Line("solid"),
                    new ReceiptBlock { Kind = "pair", Left = "Итого", Right = "580 с", Size = 20, Bold = true },
                    Line("dash"),
                    Center("Принтер работает", 15, true),
                    Center(printer, 12, false),
                    Center(register, 12, false),
                },
            };
        }

        static ReceiptBlock Center(string text, float size, bool bold)
        {
            return new ReceiptBlock { Kind = "text", Text = text ?? "", Size = size, Bold = bold, Align = "center", After = bold ? 4 : 0 };
        }

        static ReceiptBlock Line(string style) { return new ReceiptBlock { Kind = "line", Style = style }; }

        static ReceiptItem Item(params string[] cells) { return new ReceiptItem { Cells = cells }; }
    }

    /// <summary>One block of any kind: a kind uses only the fields it needs.</summary>
    sealed class ReceiptBlock
    {
        /// <summary>image, text, line, pair, items or qr.</summary>
        public string Kind { get; set; }
        public string Text { get; set; }
        public string Align { get; set; }
        public float Size { get; set; }
        public bool Bold { get; set; }
        public float After { get; set; }
        public string Style { get; set; }
        public string Left { get; set; }
        public string Right { get; set; }
        /// <summary>A picture as «data:image/png;base64,…».</summary>
        public string Data { get; set; }
        public float MaxWidth { get; set; }
        public float MaxHeight { get; set; }
        public string[] Head { get; set; }
        /// <summary>Dishes of «items», lines of dots of «qr».</summary>
        public object[] Rows { get; set; }
    }

    sealed class ReceiptItem
    {
        /// <summary>Name, quantity, price, sum.</summary>
        public string[] Cells { get; set; }
        /// <summary>A guest of the table: their name and the sum of the dishes below.</summary>
        public bool Guest { get; set; }
        public string Name { get; set; }
        public string Sum { get; set; }
    }
}

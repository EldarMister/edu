using System.Windows;
using System.Windows.Controls;

namespace EduPos.Print.Ui
{
    /// <summary>One setting as in «Параметры» of Windows: an icon, a name with an explanation, the control on the right.</summary>
    sealed class SettingCard : ContentControl
    {
        public static readonly DependencyProperty IconProperty = DependencyProperty.Register("Icon", typeof(string), typeof(SettingCard));
        public static readonly DependencyProperty HeaderProperty = DependencyProperty.Register("Header", typeof(string), typeof(SettingCard));
        public static readonly DependencyProperty DescriptionProperty = DependencyProperty.Register("Description", typeof(string), typeof(SettingCard));

        public string Icon { get { return (string)GetValue(IconProperty); } set { SetValue(IconProperty, value); } }
        public string Header { get { return (string)GetValue(HeaderProperty); } set { SetValue(HeaderProperty, value); } }
        public string Description { get { return (string)GetValue(DescriptionProperty); } set { SetValue(DescriptionProperty, value); } }
    }
}

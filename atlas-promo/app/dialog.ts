// Android's message box, for Alert.alert.
type Button = { text?: string; style?: string; onPress?: () => void };
export function askDialog(title: string, message: string, buttons: Button[], options?: { cancelable?: boolean; onDismiss?: () => void }) {
  const shade = document.createElement('div'); shade.className = 'dialog-shade';
  const box = document.createElement('div'); box.className = 'dialog'; box.setAttribute('role', 'alertdialog');
  const heading = document.createElement('h2'); heading.textContent = title; box.append(heading);
  if (message) { const text = document.createElement('p'); text.textContent = message; box.append(text); }
  const row = document.createElement('div'); row.className = 'dialog-buttons'; box.append(row);
  const close = () => shade.remove();
  for (const item of buttons) {
    const button = document.createElement('button'); button.textContent = item.text ?? 'OK';
    button.onclick = () => { close(); item.onPress?.(); }; row.append(button);
  }
  shade.onclick = event => { if (event.target === shade && options?.cancelable) { close(); options.onDismiss?.(); } };
  shade.append(box); document.body.append(shade);
}

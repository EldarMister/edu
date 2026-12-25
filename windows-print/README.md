# EDU POS Печать

The Windows program that prints the receipts and bills waiters send from their phones, and the tickets for the cooks. It starts with Windows, lives by
the clock and needs no browser. WPF on .NET Framework 4.7.1, which Windows 10 and 11 already have: one exe, no packages.

## Build and release

```powershell
powershell -ExecutionPolicy Bypass -File windows-print/build.ps1 -Publish
```

Builds the program and puts it into `frontend/public/downloads`; commit those files together with the source. To release,
raise the version in `src/AssemblyInfo.cs` first: installed copies compare it with `/downloads/print-station.json`
of their site, check the SHA-256 and update themselves.

The site adds its own address to the end of the downloaded file, so a copy from the test site works with the test site.

## Trying it without touching the computer

```powershell
EduPosPrint.exe --portable C:\some\folder
EduPosPrint.exe --portable C:\some\folder --setup
```

`--portable` keeps everything (settings, journal, shortcuts, saved files, registry keys under
`HKCU\Software\EduPosPrintPortable`) apart from an installed copy; with `--setup` it shows the installer and installs into that
folder. `EDUPOS_PRINT_THEME=light|dark` picks the theme of such a copy. Do not run the plain exe to try it: it is the
installer, and it removes the old browser print station.

## How it is made

| Where | What |
|---|---|
| `src/Program.cs`, `Instance.cs`, `Autostart.cs` | start, one copy at a time, start with Windows |
| `src/Installer.cs`, `Updater.cs`, `Shortcut.cs` | install, remove, update itself |
| `src/Station.cs` | takes requests from the server and prints them, one after another |
| `src/KitchenTickets.cs` | prints the cooks’ tickets on the printer of each station; the till (`windows-pos/`) uses the same file |
| `src/Api.cs`, `LiveEvents.cs` | the server: requests and Socket.IO events; polling when there are none |
| `src/ReceiptLayout.cs`, `Printers.cs` | draws the receipt and hands it to Windows |
| `src/Journal.cs`, `Settings.cs`, `Log.cs`, `AppPaths.cs` | what is kept on the computer: `%LOCALAPPDATA%\EduPos\Print` |
| `ui/` | the windows and the icon by the clock |

The text of a receipt comes ready from the server (`backend/src/receipt-prints/receipt-document.ts`); the same receipt on
the till is drawn by the web page, and `backend/tests/receipt-document.test.cjs` keeps the two alike.

A receipt counts as printed only when it has left the Windows queue. Windows calls many unplugged printers ready, so
a receipt that stays in the queue is the only sign: the program then says «Принтер не отвечает» and waits.

A ticket for the cooks is composed by the server too (`backend/src/kitchen/kitchen-ticket-document.ts`). A computer asks only for
the stations it has a printer for (`TicketPrinters` in the settings), and only while that printer is ready. The server gives a
ticket to one computer and gives it out again, marked «ПОВТОР», if a minute later nobody has said the paper came out.

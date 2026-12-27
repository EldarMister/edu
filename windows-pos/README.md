# EDU POS Касса

The till for Windows: the same screens, words and rules as the cash desk in the browser (`/waiter` on a wide screen), but a program of
its own. No browser inside: WPF on .NET Framework 4.7.1, which Windows 10 and 11 already have; one exe, no packages. It talks to
the same server and hears the same Socket.IO events.

**The web till is the original.** What changes in `frontend/src/features/waiter/` has to be repeated here, down to a pixel and a
word. Most files name the page they are made from.

## Build and release

```powershell
powershell -ExecutionPolicy Bypass -File windows-pos/build.ps1 -Publish
```

Builds the program and puts it into `frontend/public/downloads`; commit those files together with the source. To release,
raise the version in `src/AssemblyInfo.cs` first: installed tills compare it with the `till` part of
`/downloads/print-station.json` of their site, check the SHA-256 and update themselves when nobody is working.

People download it from «Приложения» → «Касса для Windows» in the back office or, without signing in, from `/windows-till`; from any site but the main one the file gets the address of that site at its end.
Publish the server first: a till without the internet needs `/till-offline/*` there.

## Trying it without touching the computer

```powershell
EduPosTill.exe --portable C:\some\folder
```

Everything (settings, unsent orders, journal, registry keys under `HKCU\Software\EduPosTillPortable`, saved receipts) stays in that
folder. Without `--portable` the downloaded exe is the installer.

## Without the internet

The till goes on by itself when the server does not answer: it takes orders for tables, new and added to, prints the cooks' tickets
and the receipts, takes cash, cards and QR payments, opens the cash shift. A strip on top says so and counts what waits. When the server
answers again everything is sent in the order it happened; the same order sent twice is still one order (`ownIds`).

| | |
|---|---|
| `src/Offline.cs` | whether there is a connection, what is kept to work without it, the queue of what was done |
| `src/Desk.cs` | what the server would have answered: statuses, sums, payments |
| `src/KitchenPaper.cs` | the cooks' ticket and the numbers of orders without the server |
| `backend/src/till-offline/` | takes the queue in, checks it and answers for each order |

Kept in `%LOCALAPPDATA%\EduPos\Till\offline`, encrypted for the Windows user. Someone who has signed in on this computer before can
sign in with the PIN again.

Not possible without the server, and said so: changing the dishes of a sent order, moving tables and dishes, splitting by dishes,
refunds, reports, the archive, closing the cash shift, print requests, promotions and ordo +. Sales are taken with the prices
the till knew; stock may go below zero.

## Printing

«Функции» → «Устройства» lists the printers of the computer with their state, and the printer of receipts, of bills and of the tickets of
each station is chosen there once: from then on everything prints silently. The chosen printers are watched (`src/Devices.cs`): when one is
off, out of paper or does not print, the till says it aloud, and a strip stays above the screen until it is well. Windows knows about a USB
printer at once, about one with an address in the network from a ping of ours, about the others from a document that does not come out.

Tickets are taken from the server by whichever computer has the printer (`windows-print/src/KitchenTickets.cs`,
shared with the print program): both may be installed, nothing comes out twice.

The bills and receipts the waiters ask for from their phones need nobody's approval (`src/Requests.cs`). The owner chooses in
«Устройства» → «Заявки официантов», or in the settings of the cafe, what becomes of them:

- **printed at once** by one till: it takes the requests by itself, also while it is locked. For that the session of whoever has locked it
  stays in the program (`App.Duty`) and does nothing else. While it prints by itself the computer is not let to fall asleep;
- **a request to the cashier**: a strip above the screen, a sound, the voice, and the list in «Функции» → «Печать чека».

A request is never lost: when the printer is not well it is not taken, the cashier sees it at once, and it comes out by itself as soon as
the printer works. What has gone to the printer and not come out is given back to the cashier, not printed again by itself.

## How it is made

| Where | What |
|---|---|
| `src/Program.cs`, `App.cs`, `AppPaths.cs` | start, sign in, lock, update, leave |
| `src/Server.cs`, `Live.cs`, `Store.cs`, `Model.cs` | requests, events, what is known now |
| `src/Cart.cs`, `Rules.cs` | drafts, sums, statuses and what an employee may do at each stage |
| `src/Terminal.cs` | the till: which page is shown and what its buttons do; the pages themselves are in `ui/` |
| `src/Receipt.cs`, `Receipts.cs` | the receipt line by line, as the page draws it, and handing it to the printer |
| `ui/Kit.cs`, `Edu.cs`, `Dialog.cs`, `Skin.cs`, `Shell.cs` | tiles, fields, windows, the colours of both themes, the window itself |
| `ui/Voices.cs`, `src/Voice.cs` | what is said aloud |
| `src/Devices.cs`, `ui/DevicesWindow.cs` | the printers: what each is for, whether it is well, «Устройства» |
| `src/Requests.cs`, `ui/RequestsWindow.cs` | the waiters' requests: printed by itself or shown to the cashier |

A screen is built anew from the state (`Shell.Invalidate()`), nothing is bound. Borders and shifts of a fiftieth of a pixel are there
on purpose: WPF rounds halves differently from the browser.

## Words

`src/Lang.cs` reads `assets/ky.txt`. After new phrases:

```powershell
node windows-pos/export-words.mjs --missing
```

It takes the translations from `frontend/src/lib/i18n.ts`, the program's own ones from `assets/ky-own.json`, and lists what neither has;
such a phrase is shown in Russian, as on the site.

## Not in the program

The walkie-talkie and scanning the guest's QR code with a camera: the code is typed. The back office opens in the ordinary browser.

## Not ours

- Inter, © The Inter Project Authors, SIL Open Font License 1.1: `assets/fonts/LICENSE.txt`.
- The switch of the light and dark theme: see the notice in `ui/Voices.cs` (MIT License, © 2026 JustCode14).

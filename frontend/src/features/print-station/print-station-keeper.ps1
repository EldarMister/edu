# EDU POS - печать чеков в фоне.
#
# Keeps the print station running on the till's computer with no window on the screen. The station itself is the
# /print-station page in a browser profile of its own started with --kiosk-printing: it takes waiters' requests and
# prints the very receipt the till prints. This program starts that browser, hides its window from the screen and the
# taskbar, and puts an EDU POS icon next to the clock. It starts the station again when the window is closed, the
# browser exits or the page stops answering, and shows the window when someone has to sign in.
#
# Started at sign-in from the Startup folder; -Show (the desktop shortcut) opens the station's window.
# station.json next to this file says which browser, address and profile to use; the setup program writes it.

param([switch]$Show)

$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogPath = Join-Path $Here 'keeper.log'
# The station page ends its window title with this; the rest of the title is its state and a clock.
$Mark = 'EDU POS • печать чеков'
$AppName = 'EDU POS - печать чеков'
# A page whose title has not changed for this long is stuck: its clock updates the title every minute.
$FrozenAfter = [TimeSpan]::FromMinutes(5)
# A browser window that is not the station (sign-in, an error page) for this long is shown to the people at the till.
$AttentionAfter = [TimeSpan]::FromSeconds(20)

function Write-Log([string]$Text) {
  try {
    if ((Test-Path -LiteralPath $LogPath) -and (Get-Item -LiteralPath $LogPath).Length -gt 512KB) {
      Move-Item -LiteralPath $LogPath -Destination ($LogPath + '.old') -Force
    }
    Add-Content -LiteralPath $LogPath -Value ('{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $Text) -Encoding UTF8
  } catch { }
}

# One keeper per Windows user. A second start only asks the first one to show the window.
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\EduPosPrintStation', [ref]$createdNew)
$showEvent = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, 'Local\EduPosPrintStationShow')
$quitEvent = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, 'Local\EduPosPrintStationQuit')
if (-not $createdNew) {
  if ($Show) { [void]$showEvent.Set() }
  exit
}
# A quit asked of an earlier keeper must not stop this one.
[void]$quitEvent.Reset()

try {
  $config = Get-Content -LiteralPath (Join-Path $Here 'station.json') -Raw -Encoding UTF8 | ConvertFrom-Json
} catch {
  Write-Log ('station.json: {0}' -f $_.Exception.Message)
  exit 1
}
$ExeName = [IO.Path]::GetFileName([string]$config.browser)
$ProfileDir = [string]$config.profile

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class EduPosWindows {
  private delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc proc, IntPtr lParam);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hWnd, uint command);
  [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);

  /** The browser's own top-level windows with a title: the station's app window, never its popups or helpers. */
  public static IntPtr[] AppWindows(int processId) {
    var found = new List<IntPtr>();
    EnumWindows(delegate (IntPtr hWnd, IntPtr lParam) {
      uint owner;
      GetWindowThreadProcessId(hWnd, out owner);
      if (owner != (uint)processId || GetWindow(hWnd, 4) != IntPtr.Zero) return true;
      var name = new StringBuilder(64);
      GetClassName(hWnd, name, name.Capacity);
      if (name.ToString() != "Chrome_WidgetWin_1" || Title(hWnd).Length == 0) return true;
      found.Add(hWnd);
      return true;
    }, IntPtr.Zero);
    return found.ToArray();
  }

  public static string Title(IntPtr hWnd) {
    var text = new StringBuilder(512);
    GetWindowText(hWnd, text, text.Capacity);
    return text.ToString();
  }

  public static void Close(IntPtr hWnd) {
    PostMessage(hWnd, 0x0010, IntPtr.Zero, IntPtr.Zero);
  }
}
'@

$state = @{
  Pid = 0
  # Whether the people at the till asked to see the window; otherwise it stays hidden.
  Visible = [bool]$Show
  Running = $false
  Restarting = $false
  LastLaunch = [datetime]::MinValue
  NoWindowSince = $null
  OtherPageSince = $null
  Attention = $false
  Title = ''
  TitleChangedAt = Get-Date
  Shown = @{}
  Notice = ''
  FastUntil = [datetime]::MinValue
  WarnSince = $null
}

function Get-StationProcess {
  if ($state.Pid) {
    $process = Get-Process -Id $state.Pid -ErrorAction SilentlyContinue
    if ($process -and -not $process.HasExited -and ($process.ProcessName + '.exe') -ieq $ExeName) { return $process }
    $state.Pid = 0
  }
  # The browser process of the station's profile: the one with the profile in its command line and no --type.
  $found = Get-CimInstance -ClassName Win32_Process -Filter ("Name='{0}'" -f $ExeName) -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($ProfileDir, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $_.CommandLine -notmatch '\s--type=' } |
    Select-Object -First 1
  if (-not $found) { return $null }
  $state.Pid = [int]$found.ProcessId
  return Get-Process -Id $state.Pid -ErrorAction SilentlyContinue
}

function Start-Station {
  if (((Get-Date) - $state.LastLaunch).TotalSeconds -lt 10) { return }
  $state.LastLaunch = Get-Date
  New-Item -ItemType Directory -Force -Path $ProfileDir | Out-Null
  $arguments = @(
    ('--user-data-dir="{0}"' -f $ProfileDir),
    '--kiosk-printing',
    ('--app={0}' -f $config.url),
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-crash-restore-bubble',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
    '--window-size=480,820'
  )
  if ($config.extraArgs) { $arguments += @($config.extraArgs) }
  try {
    $process = Start-Process -FilePath $config.browser -ArgumentList ($arguments -join ' ') -WindowStyle Hidden -PassThru
    Write-Log ('started the station, process {0}' -f $process.Id)
  } catch {
    Write-Log ('could not start the browser: {0}' -f $_.Exception.Message)
  }
  # The new window is hidden at once rather than at the next regular check.
  $state.FastUntil = (Get-Date).AddSeconds(15)
}

function Close-Station {
  $process = Get-StationProcess
  if (-not $process) { return }
  # A polite close first: the browser saves the session, so the station stays signed in.
  foreach ($window in [EduPosWindows]::AppWindows($process.Id)) { [EduPosWindows]::Close($window) }
  if (-not $process.WaitForExit(10000)) {
    Write-Log 'the browser did not close by itself, stopping it'
    try { $process.Kill() } catch { }
  }
  $state.Pid = 0
}

function Restart-Station([string]$Reason) {
  Write-Log ('restarting the station: {0}' -f $Reason)
  $state.Restarting = $true
  Close-Station
  $state.LastLaunch = [datetime]::MinValue
  $state.TitleChangedAt = Get-Date
  Start-Station
  $state.Restarting = $false
}

function New-TrayIcon([System.Drawing.Color]$Dot) {
  $bitmap = New-Object System.Drawing.Bitmap 32, 32
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.Clear([System.Drawing.Color]::Transparent)
  $graphics.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(9, 10, 12))), 0, 0, 31, 31)
  $font = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(36, 132, 255))
  $graphics.DrawString('e', $font, $brush, (New-Object System.Drawing.RectangleF(0, -2, 32, 32)), $format)
  if (-not $Dot.IsEmpty) {
    $graphics.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)), 17, 17, 15, 15)
    $graphics.FillEllipse((New-Object System.Drawing.SolidBrush $Dot), 19, 19, 11, 11)
  }
  $graphics.Dispose()
  return [System.Drawing.Icon]::FromHandle($bitmap.GetHicon())
}

$iconOk = New-TrayIcon ([System.Drawing.Color]::Empty)
$iconWarn = New-TrayIcon ([System.Drawing.Color]::FromArgb(245, 158, 11))

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $iconWarn
$tray.Text = $AppName
$tray.Visible = $true

function Set-Tray([string]$Status, [bool]$Warn) {
  $text = $AppName
  if ($Status) { $text = $AppName + [Environment]::NewLine + $Status }
  # The tray takes at most 63 characters.
  if ($text.Length -gt 63) { $text = $text.Substring(0, 62) + '…' }
  if ($tray.Text -ne $text) { $tray.Text = $text }
  $icon = $iconOk
  if ($Warn) { $icon = $iconWarn }
  if ($tray.Icon -ne $icon) { $tray.Icon = $icon }
}

function Show-Notice([string]$Title, [string]$Text) {
  if ($state.Notice -eq ($Title + $Text)) { return }
  $state.Notice = $Title + $Text
  $tray.ShowBalloonTip(8000, $Title, $Text, [System.Windows.Forms.ToolTipIcon]::Info)
}

function Show-StationWindow {
  $state.Visible = $true
  $process = Get-StationProcess
  if (-not $process) { Start-Station; return }
  foreach ($window in [EduPosWindows]::AppWindows($process.Id)) {
    [void][EduPosWindows]::ShowWindow($window, 9)
    [void][EduPosWindows]::SetForegroundWindow($window)
    $state.Shown[[string]$window] = $true
  }
}

function Hide-StationWindow {
  $state.Visible = $false
  $state.Attention = $false
}

function Stop-Keeper([bool]$CloseBrowser) {
  $timer.Stop()
  if ($CloseBrowser) { Close-Station }
  Write-Log ('keeper stopped (browser closed: {0})' -f $CloseBrowser)
  $tray.Visible = $false
  $tray.Dispose()
  [System.Windows.Forms.Application]::Exit()
}

function Invoke-Check {
  if ($quitEvent.WaitOne(0)) { Stop-Keeper $false; return }
  if ($showEvent.WaitOne(0)) { Show-StationWindow }

  $process = Get-StationProcess
  if (-not $process) {
    if ($state.Running -and -not $state.Restarting) {
      Write-Log 'the station browser has exited'
      if ($state.Visible) {
        Show-Notice 'Печать чеков работает в фоне' 'Окно станции закрыто, но чеки и счета продолжают печататься. Открыть окно - двойной щелчок по значку EDU POS у часов.'
      }
      $state.Visible = $false
    }
    $state.Running = $false
    $state.Shown = @{}
    Set-Tray 'Запускается…' $true
    Start-Station
    return
  }
  $state.Running = $true

  $windows = @([EduPosWindows]::AppWindows($process.Id))
  if ($windows.Count -eq 0) {
    # The browser runs in the background without the station's window: it is opened again.
    if (-not $state.NoWindowSince) { $state.NoWindowSince = Get-Date }
    elseif (((Get-Date) - $state.NoWindowSince).TotalSeconds -gt 15) {
      Write-Log 'the browser has no station window'
      $state.NoWindowSince = $null
      Start-Station
    }
    Set-Tray 'Запускается…' $true
    return
  }
  $state.NoWindowSince = $null

  $station = $windows | Where-Object { [EduPosWindows]::Title($_).Contains($Mark) } | Select-Object -First 1
  if ($station) {
    $state.OtherPageSince = $null
    $state.Attention = $false
    $title = [EduPosWindows]::Title($station)
    if ($title -ne $state.Title) {
      $state.Title = $title
      $state.TitleChangedAt = Get-Date
    } elseif (((Get-Date) - $state.TitleChangedAt) -gt $FrozenAfter) {
      Restart-Station 'the page has not updated its title for 5 minutes'
      return
    }
    $warn = $title.StartsWith('! ')
    $status = ($title.TrimStart('!', ' ') -split ' · ')[0]
    Set-Tray $status $warn
    # A problem is announced once it lasts a minute: a short loss of the connection passes by itself.
    if (-not $warn) { $state.WarnSince = $null; $state.Notice = '' }
    elseif (-not $state.WarnSince) { $state.WarnSince = Get-Date }
    elseif (((Get-Date) - $state.WarnSince).TotalSeconds -gt 60) { Show-Notice 'Печать чеков' $status }
  } else {
    # Sign-in, a loading page or an error page: the station does not print until someone sees to it.
    if (-not $state.OtherPageSince) { $state.OtherPageSince = Get-Date }
    if (((Get-Date) - $state.OtherPageSince) -gt $AttentionAfter) {
      if (-not $state.Attention) {
        $state.Attention = $true
        Write-Log ('the station needs attention: {0}' -f [EduPosWindows]::Title($windows[0]))
        Show-Notice 'Печать чеков остановлена' 'Откройте окно станции печати и войдите кассиром или администратором.'
      }
      Set-Tray 'Нужен вход в станцию' $true
    } else {
      Set-Tray 'Загружается…' $true
    }
  }

  $wantVisible = $state.Visible -or $state.Attention
  foreach ($window in $windows) {
    $key = [string]$window
    $visible = [EduPosWindows]::IsWindowVisible($window)
    if ($wantVisible) {
      if ($visible -and [EduPosWindows]::IsIconic($window) -and $state.Shown[$key] -and -not $state.Attention) {
        # Minimised by the people at the till: it goes to the tray instead of the taskbar.
        Hide-StationWindow
        [void][EduPosWindows]::ShowWindow($window, 0)
        continue
      }
      if (-not $visible) {
        [void][EduPosWindows]::ShowWindow($window, 9)
        [void][EduPosWindows]::SetForegroundWindow($window)
      }
      $state.Shown[$key] = $true
    } elseif ($visible) {
      [void][EduPosWindows]::ShowWindow($window, 0)
      $state.Shown.Remove($key)
    }
  }
}

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$header = $menu.Items.Add($AppName)
$header.Enabled = $false
[void]$menu.Items.Add('-')
$menu.Items.Add('Открыть окно станции').add_Click({ Show-StationWindow })
$menu.Items.Add('Спрятать окно').add_Click({
  Hide-StationWindow
  Invoke-Check
})
$menu.Items.Add('Перезапустить станцию').add_Click({ Restart-Station 'asked from the tray' })
[void]$menu.Items.Add('-')
$menu.Items.Add('Выключить печать чеков').add_Click({
  $answer = [System.Windows.Forms.MessageBox]::Show(
    'Чеки и счета по заявкам официантов перестанут печататься на этом компьютере. Печать включится снова после перезагрузки компьютера или по ярлыку «EDU POS - печать чеков» на рабочем столе.',
    $AppName, [System.Windows.Forms.MessageBoxButtons]::OKCancel, [System.Windows.Forms.MessageBoxIcon]::Warning)
  if ($answer -eq [System.Windows.Forms.DialogResult]::OK) { Stop-Keeper $true }
})
$tray.ContextMenuStrip = $menu
$tray.add_DoubleClick({ Show-StationWindow })

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.add_Tick({
  try {
    Invoke-Check
  } catch {
    Write-Log ('check failed: {0}' -f $_.Exception.Message)
  }
  if ($timer.Enabled) {
    $interval = 2000
    if ((Get-Date) -lt $state.FastUntil) { $interval = 300 }
    if ($timer.Interval -ne $interval) { $timer.Interval = $interval }
  }
})

Write-Log ('keeper started: {0} {1}' -f $ExeName, $config.url)
$timer.Start()
[System.Windows.Forms.Application]::Run()
$mutex.ReleaseMutex()

<# :
@echo off
setlocal
rem EDU POS print station setup. The PowerShell part below does the work; this part only starts it.
set "EDU_POS_SETUP=%~f0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "& ([ScriptBlock]::Create([IO.File]::ReadAllText($env:EDU_POS_SETUP, [Text.Encoding]::UTF8)))"
echo.
pause
exit /b
#>

# The till's computer gets a print station that works in the background: a separate browser profile started with
# --kiosk-printing, so the receipt goes to the default printer without the print dialog, kept running with no window on
# the screen by a small program with an icon next to the clock (print-station.ps1). A lock or an exit at the till does
# not stop it, and a closed window comes back by itself. Set EDU_POS_SETUP_DRY_RUN=1 to see what would be done without
# changing anything.

$ErrorActionPreference = 'Stop'
$StationUrl = '__EDU_POS_STATION_URL__'
# The background program, print-station.ps1, as UTF-8 with a byte order mark: Windows PowerShell needs it for Cyrillic.
$KeeperBase64 = '__EDU_POS_KEEPER__'
$ShortcutName = 'EDU POS - печать чеков'
$DryRun = $env:EDU_POS_SETUP_DRY_RUN -eq '1'

function Say([string]$Text, [string]$Color = 'Gray') {
  Write-Host ('  ' + $Text) -ForegroundColor $Color
}

function Find-Browser {
  $roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ }
  foreach ($relative in @('Google\Chrome\Application\chrome.exe', 'Microsoft\Edge\Application\msedge.exe')) {
    foreach ($root in $roots) {
      $path = Join-Path $root $relative
      if (Test-Path -LiteralPath $path) { return $path }
    }
  }
  foreach ($exe in @('chrome.exe', 'msedge.exe')) {
    foreach ($hive in @('HKCU:', 'HKLM:')) {
      $key = "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe"
      if (Test-Path -LiteralPath $key) {
        $path = (Get-Item -LiteralPath $key).GetValue('')
        if ($path -and (Test-Path -LiteralPath $path)) { return $path }
      }
    }
  }
  return $null
}

function Select-ReceiptPrinter {
  $printers = @(Get-CimInstance -ClassName Win32_Printer | Sort-Object -Property Name)
  if ($printers.Count -eq 0) {
    Say 'Принтеры не найдены. Подключите принтер чеков, установите его драйвер и запустите программу ещё раз.' 'Yellow'
    return
  }
  Say 'Принтеры на этом компьютере:'
  for ($i = 0; $i -lt $printers.Count; $i++) {
    $mark = ''
    if ($printers[$i].Default) { $mark = '   <- сейчас по умолчанию' }
    Say ('{0}. {1}{2}' -f ($i + 1), $printers[$i].Name, $mark) 'White'
  }
  Write-Host ''
  Say 'Чеки печатаются на принтер по умолчанию.'
  if ($DryRun) { return }
  $answer = "$(Read-Host '  Номер принтера чеков (Enter - оставить как есть)')".Trim()
  if (-not $answer) { return }
  $number = 0
  if (-not [int]::TryParse($answer, [ref]$number) -or $number -lt 1 -or $number -gt $printers.Count) {
    Say 'Такого номера нет, принтер по умолчанию не менялся.' 'Yellow'
    return
  }
  $printer = $printers[$number - 1]
  $result = Invoke-CimMethod -InputObject $printer -MethodName SetDefaultPrinter
  if ($result.ReturnValue -ne 0) {
    Say ('Не удалось сделать принтер «{0}» принтером по умолчанию (код {1}). Сделайте это в «Параметры» → «Принтеры и сканеры».' -f $printer.Name, $result.ReturnValue) 'Yellow'
    return
  }
  # Windows 10 and 11 move the default to the printer used last; the receipt printer has to stay.
  Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Windows' -Name 'LegacyDefaultPrinterMode' -Value 1 -Type DWord
  Say ('Принтер по умолчанию: {0}' -f $printer.Name) 'Green'
}

try {
  Write-Host ''
  Say 'EDU POS - станция печати' 'Cyan'
  Say 'Чеки и счета по заявкам официантов будут печататься на этом компьютере сами, в фоне и без окна печати.'
  if ($DryRun) { Say 'Проверка: ничего не меняется.' 'Yellow' }
  Write-Host ''

  $browser = Find-Browser
  if (-not $browser) {
    Say 'Не найден Google Chrome или Microsoft Edge. Установите Google Chrome и запустите программу ещё раз.' 'Red'
    return
  }
  Say ('Браузер: {0}' -f $browser)
  Write-Host ''

  Select-ReceiptPrinter
  Write-Host ''

  # A profile of its own: the flags always apply, and the till's own browser and its sign-ins stay apart.
  $profileDir = Join-Path $env:LOCALAPPDATA 'EduPos\PrintStation'
  $programDir = Join-Path $env:LOCALAPPDATA 'EduPos\PrintStationProgram'
  $keeperPath = Join-Path $programDir 'print-station.ps1'
  $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $keeperArguments = ('-NoLogo -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $keeperPath)
  $places = @(
    @{ Folder = [Environment]::GetFolderPath('Desktop'); Arguments = ($keeperArguments + ' -Show'); Label = 'на рабочем столе: открывает окно станции' },
    @{ Folder = [Environment]::GetFolderPath('Startup'); Arguments = $keeperArguments; Label = 'в автозагрузке Windows: печать включится сама после включения компьютера' }
  )

  if ($DryRun) {
    Say ('Профиль станции: {0}' -f $profileDir)
    Say ('Программа: {0}' -f $keeperPath)
    Say ('Адрес станции: {0}' -f $StationUrl)
    foreach ($place in $places) { Say ('Ярлык: {0}' -f (Join-Path $place.Folder ($ShortcutName + '.lnk'))) }
    return
  }

  # A copy already running is asked to stop first; the browser it kept stays open and the new copy takes it over.
  try {
    $quit = [System.Threading.EventWaitHandle]::OpenExisting('Local\EduPosPrintStationQuit')
    [void]$quit.Set()
    Start-Sleep -Seconds 4
  } catch { }

  New-Item -ItemType Directory -Force -Path $profileDir, $programDir | Out-Null
  [IO.File]::WriteAllBytes($keeperPath, [Convert]::FromBase64String($KeeperBase64))
  $config = [ordered]@{ browser = $browser; url = $StationUrl; profile = $profileDir }
  [IO.File]::WriteAllText((Join-Path $programDir 'station.json'), ($config | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))

  $shell = New-Object -ComObject WScript.Shell
  foreach ($place in $places) {
    $link = $shell.CreateShortcut((Join-Path $place.Folder ($ShortcutName + '.lnk')))
    $link.TargetPath = $powershell
    $link.Arguments = $place.Arguments
    $link.WorkingDirectory = $programDir
    $link.WindowStyle = 7
    $link.IconLocation = "$env:SystemRoot\System32\shell32.dll,16"
    $link.Description = 'Печать чеков и счетов по заявкам официантов в фоне, без окна печати'
    $link.Save()
    Say ('Ярлык «{0}» - {1}.' -f $ShortcutName, $place.Label) 'Green'
  }

  Start-Process -FilePath $powershell -ArgumentList ($keeperArguments + ' -Show')
  Write-Host ''
  Say 'Готово. Печать чеков работает в фоне: значок EDU POS у часов.' 'Green'
  Say 'В открывшемся окне войдите кассиром или администратором и нажмите «Пробная печать».'
  Say 'Потом окно можно закрыть или свернуть: чеки продолжат печататься.'
  Say 'Открыть окно снова - двойной щелчок по значку EDU POS у часов или ярлык на рабочем столе.'
  Say 'Выключить печать - правый щелчок по значку, «Выключить печать чеков».'
} catch {
  Write-Host ''
  Say ('Ошибка: {0}' -f $_.Exception.Message) 'Red'
}

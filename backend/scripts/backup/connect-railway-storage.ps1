# Подключает хранилище для копий рабочей базы (docs/production-db-backups.md).
# Создаёт в Railway отдельный проект с закрытым хранилищем и передаёт его ключи в секреты GitHub.
# Ключи на экран не выводятся. Повторный запуск ничего не создаёт заново, только обновляет секреты.
$ErrorActionPreference = 'Stop'
$repo = 'EldarMister/edu'
$project = 'edu-pos-backups'
$bucket = 'backups'

function Assert-Success($what) { if ($LASTEXITCODE -ne 0) { throw "Не получилось: $what" } }

# Windows PowerShell считает ошибкой любую строку в stderr, поэтому такие команды идут через Invoke-Quiet.
function Invoke-Quiet([scriptblock]$command) { $ErrorActionPreference = 'Continue'; & $command *> $null }

Invoke-Quiet { gh auth status --hostname github.com }
Assert-Success 'войти в GitHub. Выполните gh auth login и запустите ещё раз'
Invoke-Quiet { railway whoami }
Assert-Success 'войти в Railway. Выполните railway login и запустите ещё раз'

# Railway запоминает проект за папкой, поэтому работаем в своей временной.
$folder = Join-Path ([IO.Path]::GetTempPath()) ('edu-pos-backups-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $folder | Out-Null
Push-Location $folder
try {
    $projects = railway list --json | Out-String | ConvertFrom-Json
    Assert-Success 'прочитать проекты Railway'
    if (@($projects | Where-Object { $_.name -eq $project }).Count -gt 0) {
        railway link --project $project --environment production | Out-Null
    } else {
        Write-Host "Создаю проект Railway «$project»"
        railway init --name $project | Out-Null
    }
    Assert-Success "открыть проект $project"

    $buckets = railway bucket list --json | Out-String | ConvertFrom-Json
    Assert-Success 'прочитать хранилища'
    if (@($buckets | Where-Object { $_.name -eq $bucket }).Count -eq 0) {
        Write-Host "Создаю хранилище «$bucket»"
        railway bucket create $bucket --region ams --json | Out-Null
        Assert-Success 'создать хранилище'
    }

    $keys = railway bucket credentials --bucket $bucket --json | Out-String | ConvertFrom-Json
    Assert-Success 'получить ключи хранилища'
    $secrets = [ordered]@{
        BACKUP_S3_ENDPOINT = $keys.endpoint
        BACKUP_S3_BUCKET = $keys.bucketName
        BACKUP_S3_REGION = $keys.region
        BACKUP_S3_ACCESS_KEY_ID = $keys.accessKeyId
        BACKUP_S3_SECRET_ACCESS_KEY = $keys.secretAccessKey
    }
    foreach ($name in $secrets.Keys) {
        if (-not $secrets[$name]) { throw "Railway не вернул значение для $name" }
        $secrets[$name] | gh secret set $name --repo $repo | Out-Null
        Assert-Success "сохранить секрет $name в GitHub"
    }
    Write-Host 'Готово: хранилище подключено, ключи сохранены в секретах GitHub.'
} finally {
    Invoke-Quiet { railway unlink --yes }
    Pop-Location
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
}

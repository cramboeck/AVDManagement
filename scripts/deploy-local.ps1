<#
.SYNOPSIS
    Lokales Deployment von ZeroStress Cockpit auf einem Windows-Rechner.

.DESCRIPTION
    Bringt einen lokalen Stand in einem Durchlauf auf den aktuellen Code:
      1. Voraussetzungen pruefen (Node 22, npm, Docker, Git)
      2. Optional: git pull (nur Fast-Forward, nur bei sauberem Arbeitsbaum)
      3. .env.local pruefen und bekannte Fehlwerte korrigieren
         (Sicherung vorher, Werte werden nie ausgegeben)
      4. Postgres und Redis per Docker Compose starten, auf "healthy" warten
      5. npm ci, alte Build-Ausgaben entfernen, types und core bauen
      6. Datenbankschema anwenden (npm run db:push)
      7. Aufraeumen: verwaiste Container, unbenutzte Images, Next-Cache
      8. Optional: API und Web in eigenen Fenstern starten

    Docker-Volumes (Datenbank, Redis) werden nie geloescht.

    PowerShell 5.1-kompatibel, ASCII-only.

.PARAMETER Pull
    Vorher "git pull --ff-only" auf dem aktuellen Branch ausfuehren.

.PARAMETER Start
    Am Ende API (Port 3001) und Web (Port 3002) in zwei neuen Fenstern starten.

.PARAMETER StopRunning
    Prozesse, die bereits auf Port 3001 oder 3002 lauschen, vorher beenden.
    Ohne diesen Schalter bricht -Start ab, wenn die Ports belegt sind.

.PARAMETER SkipDbPush
    Schema nicht anwenden.

.PARAMETER SkipCleanup
    Keine Images und Caches aufraeumen.

.PARAMETER KeepNextCache
    apps/web/.next nicht loeschen (schnellerer erster Seitenaufruf).

.EXAMPLE
    .\scripts\deploy-local.ps1 -Pull -StopRunning -Start
#>

[CmdletBinding()]
param(
    [switch]$Pull,
    [switch]$Start,
    [switch]$StopRunning,
    [switch]$SkipDbPush,
    [switch]$SkipCleanup,
    [switch]$KeepNextCache
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
Set-Location -Path $Root
$EnvFile = Join-Path -Path $Root -ChildPath '.env.local'
$EnvExample = Join-Path -Path $Root -ChildPath '.env.example'

# --- Ausgabe ---------------------------------------------------------------

function Write-Step([string]$Text) {
    Write-Host ''
    Write-Host ('==> ' + $Text) -ForegroundColor Cyan
}

function Write-Info([string]$Text) {
    Write-Host ('    ' + $Text)
}

function Write-Warn([string]$Text) {
    Write-Host ('    WARN: ' + $Text) -ForegroundColor Yellow
}

function Stop-Deploy([string]$Text) {
    Write-Host ''
    Write-Host ('FEHLER: ' + $Text) -ForegroundColor Red
    exit 1
}

# Fuehrt ein externes Programm aus und bricht bei Exit-Code ungleich 0 ab
function Invoke-Native([string]$FilePath, [string[]]$Arguments, [string]$What) {
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        Stop-Deploy ($What + ' fehlgeschlagen (Exit-Code ' + $LASTEXITCODE + ').')
    }
}

# --- .env.local ------------------------------------------------------------

# Liest die Datei als Zeilenliste (UTF-8), damit Kommentare und Reihenfolge erhalten bleiben
function Read-EnvLines([string]$Path) {
    $lines = New-Object -TypeName System.Collections.Generic.List[string]
    foreach ($line in [System.IO.File]::ReadAllLines($Path, [System.Text.Encoding]::UTF8)) {
        $lines.Add($line)
    }
    return , $lines
}

function Get-EnvValue($Lines, [string]$Key) {
    foreach ($line in $Lines) {
        if ($line -match ('^\s*' + [regex]::Escape($Key) + '\s*=(.*)$')) {
            return $Matches[1].Trim().Trim('"')
        }
    }
    return $null
}

# Setzt einen Wert; fehlt der Schluessel, wird er angehaengt. Gibt $true bei Aenderung zurueck.
function Set-EnvValue($Lines, [string]$Key, [string]$Value) {
    for ($i = 0; $i -lt $Lines.Count; $i++) {
        if ($Lines[$i] -match ('^\s*' + [regex]::Escape($Key) + '\s*=(.*)$')) {
            if ($Matches[1].Trim().Trim('"') -eq $Value) { return $false }
            $Lines[$i] = $Key + '=' + $Value
            return $true
        }
    }
    $Lines.Add($Key + '=' + $Value)
    return $true
}

function Update-EnvFile {
    if (-not (Test-Path -Path $EnvFile)) {
        Copy-Item -Path $EnvExample -Destination $EnvFile
        Write-Warn '.env.local fehlte und wurde aus .env.example angelegt.'
    }

    $lines = Read-EnvLines $EnvFile
    $original = ($lines -join "`n")
    $changed = New-Object -TypeName System.Collections.Generic.List[string]

    # Datenbank und Redis: Compose bindet nur 127.0.0.1, Windows loest localhost oft zu ::1 auf
    $db = Get-EnvValue $lines 'DATABASE_URL'
    if ($null -eq $db -or $db -eq '') {
        [void](Set-EnvValue $lines 'DATABASE_URL' 'postgresql://zerostress:dev_password_only@127.0.0.1:5432/zerostress')
        $changed.Add('DATABASE_URL (Standardwert gesetzt)')
    } elseif ($db -match '@localhost[:/]') {
        [void](Set-EnvValue $lines 'DATABASE_URL' ($db -replace '@localhost([:/])', '@127.0.0.1$1'))
        $changed.Add('DATABASE_URL (localhost -> 127.0.0.1)')
    }

    $redis = Get-EnvValue $lines 'REDIS_URL'
    if ($null -eq $redis -or $redis -eq '') {
        [void](Set-EnvValue $lines 'REDIS_URL' 'redis://127.0.0.1:6379')
        $changed.Add('REDIS_URL (Standardwert gesetzt)')
    } elseif ($redis -match '://localhost[:/]') {
        [void](Set-EnvValue $lines 'REDIS_URL' ($redis -replace '://localhost([:/])', '://127.0.0.1$1'))
        $changed.Add('REDIS_URL (localhost -> 127.0.0.1)')
    }

    # Web laeuft auf 3002, API auf 3001. Alter Wert 3000 fuehrt nach dem Consent ins Leere.
    $appUrl = Get-EnvValue $lines 'NEXT_PUBLIC_APP_URL'
    if ($null -eq $appUrl -or $appUrl -eq '') {
        [void](Set-EnvValue $lines 'NEXT_PUBLIC_APP_URL' 'http://localhost:3002')
        $changed.Add('NEXT_PUBLIC_APP_URL (Standardwert gesetzt)')
    } elseif ($appUrl -match '^https?://(localhost|127\.0\.0\.1):3000/?$') {
        [void](Set-EnvValue $lines 'NEXT_PUBLIC_APP_URL' ($appUrl -replace ':3000', ':3002'))
        $changed.Add('NEXT_PUBLIC_APP_URL (Port 3000 -> 3002)')
    }

    foreach ($key in @('API_URL', 'NEXT_PUBLIC_API_URL')) {
        $value = Get-EnvValue $lines $key
        if ($null -eq $value -or $value -eq '') {
            [void](Set-EnvValue $lines $key 'http://localhost:3001')
            $changed.Add($key + ' (Standardwert gesetzt)')
        } elseif ($value -match '^https?://(localhost|127\.0\.0\.1):(3000|3002)/?$') {
            [void](Set-EnvValue $lines $key ($value -replace ':(3000|3002)', ':3001'))
            $changed.Add($key + ' (zeigte auf das Web statt auf die API, jetzt Port 3001)')
        }
    }

    if ($changed.Count -gt 0) {
        $backup = $EnvFile + '.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
        [System.IO.File]::WriteAllText($backup, $original, (New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false))
        [System.IO.File]::WriteAllLines($EnvFile, $lines, (New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false))
        Write-Info ('Sicherung: ' + (Split-Path -Leaf $backup))
        foreach ($c in $changed) { Write-Info ('Korrigiert: ' + $c) }
    } else {
        Write-Info 'Keine Korrektur noetig.'
    }

    # Pflichtwerte und Platzhalter pruefen (nur Schluesselnamen ausgeben, nie Werte)
    $problems = New-Object -TypeName System.Collections.Generic.List[string]
    foreach ($key in @('ENTRA_CLIENT_ID', 'ENTRA_TENANT_ID', 'NEXT_PUBLIC_ENTRA_CLIENT_ID', 'NEXT_PUBLIC_ENTRA_TENANT_ID', 'JWT_SECRET')) {
        $value = Get-EnvValue $lines $key
        if ($null -eq $value -or $value -eq '' -or $value -like 'your-*') {
            $problems.Add($key)
        }
    }
    $secret = Get-EnvValue $lines 'ENTRA_CLIENT_SECRET'
    $certPem = Get-EnvValue $lines 'ENTRA_CLIENT_CERTIFICATE_PEM'
    $certPath = Get-EnvValue $lines 'ENTRA_CLIENT_CERTIFICATE_PATH'
    $vault = Get-EnvValue $lines 'KEY_VAULT_URL'
    $hasCredential = ($secret -and $secret -notlike 'your-*') -or $certPem -or $certPath -or $vault
    if (-not $hasCredential) {
        $problems.Add('ENTRA_CLIENT_SECRET oder ENTRA_CLIENT_CERTIFICATE_* oder KEY_VAULT_URL')
    }
    if ($problems.Count -gt 0) {
        Stop-Deploy ('In .env.local fehlen Werte oder stehen noch Platzhalter: ' + ($problems -join ', '))
    }

    $clientId = Get-EnvValue $lines 'ENTRA_CLIENT_ID'
    $publicClientId = Get-EnvValue $lines 'NEXT_PUBLIC_ENTRA_CLIENT_ID'
    if ($clientId -ne $publicClientId -and -not (Get-EnvValue $lines 'NEXT_PUBLIC_ENTRA_LOGIN_CLIENT_ID')) {
        Write-Warn 'ENTRA_CLIENT_ID und NEXT_PUBLIC_ENTRA_CLIENT_ID unterscheiden sich (ohne eigene Login-App muessen sie gleich sein).'
    }
    if ((Get-EnvValue $lines 'JWT_SECRET') -eq 'dev-secret-change-in-production') {
        Write-Warn 'JWT_SECRET ist der Beispielwert. Lokal in Ordnung, auf einem Server nie.'
    }
    if ((Get-EnvValue $lines 'CONSOLE_READ_ONLY') -eq 'true') {
        Write-Info 'CONSOLE_READ_ONLY=true: schreibende Jobs sind gesperrt.'
    }
}

# --- Docker ----------------------------------------------------------------

function Wait-Healthy([string]$Container, [int]$TimeoutSeconds) {
    # Windows PowerShell 5.1 macht aus umgeleitetem stderr sonst einen Abbruch
    $ErrorActionPreference = 'Continue'
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $status = (& docker inspect --format '{{.State.Health.Status}}' $Container 2>$null)
        if ($LASTEXITCODE -eq 0 -and $status -eq 'healthy') {
            Write-Info ($Container + ': healthy')
            return
        }
        Start-Sleep -Seconds 2
    }
    Stop-Deploy ($Container + ' wurde nicht healthy. Pruefen mit: docker logs ' + $Container + '. Haengt Docker, hilft oft: Docker Desktop neu starten oder "wsl --shutdown".')
}

# Entfernt alte Postgres-/Redis-Images, die Compose nicht mehr nutzt und kein Container verwendet
function Remove-StaleImages {
    $ErrorActionPreference = 'Continue'
    $wanted = @(& docker compose config --images)
    if ($LASTEXITCODE -ne 0) {
        Write-Warn 'docker compose config --images fehlgeschlagen, alte Images werden nicht aufgeraeumt.'
        return
    }
    $repos = @($wanted | ForEach-Object { ($_ -split ':')[0] } | Select-Object -Unique)

    # Image-IDs, die irgendein Container (auch gestoppt, auch anderer Projekte) verwendet
    $inUse = @{}
    foreach ($id in @(& docker ps -a --format '{{.Image}}')) {
        $resolved = (& docker image inspect --format '{{.Id}}' $id 2>$null)
        if ($LASTEXITCODE -eq 0 -and $resolved) { $inUse[$resolved] = $true }
    }

    $removed = 0
    foreach ($row in @(& docker image ls --no-trunc --format '{{.Repository}}:{{.Tag}}|{{.ID}}')) {
        $parts = $row -split '\|'
        $ref = $parts[0]
        $imageId = $parts[1]
        $repo = ($ref -split ':')[0]
        if ($repos -notcontains $repo) { continue }
        if ($wanted -contains $ref) { continue }
        if ($inUse.ContainsKey($imageId)) {
            Write-Info ('Behalten (von einem Container verwendet): ' + $ref)
            continue
        }
        & docker image rm $ref | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-Info ('Entfernt: ' + $ref)
            $removed++
        } else {
            Write-Warn ('Konnte nicht entfernt werden: ' + $ref)
        }
    }

    # Unbenannte Zwischenstaende ("<none>") gehoeren keinem Container und sind sicher entfernbar
    & docker image prune --force | Out-Null
    Write-Info ('Alte Images entfernt: ' + $removed + ', unbenannte Images bereinigt.')
}

# --- Ports -----------------------------------------------------------------

function Get-PortOwner([int]$Port) {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $conn) { return $null }
    return Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
}

function Clear-Ports {
    foreach ($port in @(3001, 3002)) {
        $proc = Get-PortOwner $port
        if ($null -eq $proc) { continue }
        if ($StopRunning) {
            Write-Info ('Beende ' + $proc.ProcessName + ' (PID ' + $proc.Id + ') auf Port ' + $port)
            Stop-Process -Id $proc.Id -Force
        } else {
            Write-Warn ('Port ' + $port + ' ist belegt von ' + $proc.ProcessName + ' (PID ' + $proc.Id + '). Laufende Dev-Server nach dem Skript neu starten oder -StopRunning verwenden.')
        }
    }
}

# --- Ablauf ----------------------------------------------------------------

Write-Step 'Voraussetzungen'
foreach ($tool in @('node', 'npm', 'docker', 'git')) {
    if (-not (Get-Command -Name $tool -ErrorAction SilentlyContinue)) {
        Stop-Deploy ($tool + ' nicht gefunden.')
    }
}
$nodeVersion = (& node --version).TrimStart('v')
if ([int]($nodeVersion -split '\.')[0] -lt 22) {
    Stop-Deploy ('Node ' + $nodeVersion + ' ist zu alt, benoetigt wird 22 oder neuer: winget install OpenJS.NodeJS.LTS')
}
Write-Info ('Node ' + $nodeVersion)
function Test-Docker {
    $ErrorActionPreference = 'Continue'
    & docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
}
if (-not (Test-Docker)) {
    Stop-Deploy 'Docker antwortet nicht. Docker Desktop starten und warten, bis es "running" meldet.'
}
Write-Info 'Docker laeuft'

if ($Pull) {
    Write-Step 'git pull'
    # Nur geaenderte versionierte Dateien blockieren; unversionierte ueberschreibt git pull nicht
    $dirty = @(& git status --porcelain --untracked-files=no)
    if ($dirty.Count -gt 0) {
        Write-Info 'Geaenderte Dateien:'
        foreach ($line in $dirty) { Write-Info ('  ' + $line) }
        Stop-Deploy 'Es gibt lokale Aenderungen (siehe oben). Erst committen, mit "git stash" beiseitelegen oder bei erzeugten Dateien mit "git checkout -- <datei>" verwerfen.'
    }
    Invoke-Native 'git' @('pull', '--ff-only') 'git pull'
    Write-Info ('Stand: ' + (& git log --oneline -1))
}

Write-Step '.env.local pruefen'
Update-EnvFile

Write-Step 'Laufende Dev-Server'
Clear-Ports

Write-Step 'Postgres und Redis starten'
Invoke-Native 'docker' @('compose', 'up', '--detach', '--remove-orphans') 'docker compose up'
Wait-Healthy 'zerostress-postgres' 90
Wait-Healthy 'zerostress-redis' 60

Write-Step 'Abhaengigkeiten installieren'
# npm ci installiert exakt den Stand aus package-lock.json und aendert ihn nie;
# npm install wuerde die Datei je nach npm-Version umschreiben und den naechsten Pull blockieren
Invoke-Native 'npm' @('ci', '--no-audit', '--no-fund') 'npm ci'

Write-Step 'types und core bauen'
# Alte Ausgaben entfernen, damit geloeschte Quelldateien nicht als Leichen in dist/ bleiben
foreach ($dir in @('packages\types\dist', 'packages\core\dist')) {
    $full = Join-Path -Path $Root -ChildPath $dir
    if (Test-Path -Path $full) { Remove-Item -Path $full -Recurse -Force }
}
Get-ChildItem -Path (Join-Path -Path $Root -ChildPath 'packages') -Filter '*.tsbuildinfo' -Recurse -ErrorAction SilentlyContinue | Remove-Item -Force
Invoke-Native 'npm' @('run', 'build', '--workspace=@zerostress/types') 'Build @zerostress/types'
Invoke-Native 'npm' @('run', 'build', '--workspace=@zerostress/core') 'Build @zerostress/core'

if (-not $SkipDbPush) {
    Write-Step 'Datenbankschema anwenden'
    Write-Info 'Fragt drizzle-kit nach "data-loss statements": immer "No, abort" waehlen (siehe docs/setup/local-development.md).'
    Invoke-Native 'npm' @('run', 'db:push') 'db:push'
}

if (-not $SkipCleanup) {
    Write-Step 'Aufraeumen'
    Remove-StaleImages
    if (-not $KeepNextCache) {
        $nextDir = Join-Path -Path $Root -ChildPath 'apps\web\.next'
        if (Test-Path -Path $nextDir) {
            Remove-Item -Path $nextDir -Recurse -Force
            Write-Info 'apps/web/.next geloescht (erster Seitenaufruf kompiliert neu).'
        }
    }
    $backups = @(Get-ChildItem -Path $Root -Filter '.env.local.bak-*' -Force -ErrorAction SilentlyContinue | Sort-Object -Property LastWriteTime -Descending)
    if ($backups.Count -gt 3) {
        $backups | Select-Object -Skip 3 | Remove-Item -Force
        Write-Info ('Alte .env.local-Sicherungen entfernt: ' + ($backups.Count - 3) + ' (die neuesten 3 bleiben).')
    }
}

if ($Start) {
    Write-Step 'API und Web starten'
    foreach ($port in @(3001, 3002)) {
        if ($null -ne (Get-PortOwner $port)) {
            Stop-Deploy ('Port ' + $port + ' ist noch belegt. Mit -StopRunning erneut ausfuehren oder den Prozess beenden.')
        }
    }
    $apiCmd = "Set-Location -Path '" + $Root + "'; npm run dev --workspace=@zerostress/api"
    $webCmd = "Set-Location -Path '" + $Root + "'; npm run dev --workspace=@zerostress/web"
    Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-Command', $apiCmd) | Out-Null
    Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-Command', $webCmd) | Out-Null
    Write-Info 'API: http://localhost:3001/health'
    Write-Info 'Web: http://localhost:3002'
} else {
    Write-Step 'Fertig'
    Write-Info 'Starten (zwei Fenster):'
    Write-Info '  npm run dev --workspace=@zerostress/api'
    Write-Info '  npm run dev --workspace=@zerostress/web'
    Write-Info 'Oder das Skript mit -Start ausfuehren.'
}

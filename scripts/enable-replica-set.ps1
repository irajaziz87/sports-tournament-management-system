# Converts the installed MongoDB Windows service (standalone) into a
# single-node replica set "rs0" so that multi-document transactions work.
# Must run as Administrator. Safe to run more than once.

$ErrorActionPreference = 'Stop'
$cfg = 'C:\Program Files\MongoDB\Server\9.0\bin\mongod.cfg'
$log = Join-Path $PSScriptRoot 'enable-replica-set.log'

Start-Transcript -Path $log -Force | Out-Null
try {
    $text = Get-Content $cfg -Raw
    if ($text -match '(?m)^\s*replSetName:\s*rs0') {
        Write-Host 'mongod.cfg already has replSetName rs0.'
    } else {
        Copy-Item $cfg "$cfg.bak" -Force
        Write-Host "Backup written to $cfg.bak"
        $text = $text -replace '(?m)^#replication:\s*$', "replication:`r`n  replSetName: rs0"
        if ($text -notmatch '(?m)^replication:') {
            $text += "`r`nreplication:`r`n  replSetName: rs0`r`n"
        }
        Set-Content -Path $cfg -Value $text -Encoding ascii
        Write-Host 'mongod.cfg updated with replication.replSetName = rs0'
    }

    Write-Host 'Restarting MongoDB service...'
    Restart-Service -Name MongoDB -Force
    (Get-Service MongoDB).WaitForStatus('Running', [TimeSpan]::FromSeconds(60))
    Write-Host 'MongoDB service is running.'
    Write-Host 'RESULT: OK'
} catch {
    Write-Host "RESULT: FAILED - $($_.Exception.Message)"
} finally {
    Stop-Transcript | Out-Null
}

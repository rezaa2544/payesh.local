# Read-only operational checks: no installs, database reads, updates, backup deletion or network writes.
param([string]$StateDirectory = 'C:\ProgramData\PayeshDevOps')
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$expected=Join-Path $env:ProgramData 'PayeshDevOps'
if([IO.Path]::GetFullPath($StateDirectory).TrimEnd('\') -ne [IO.Path]::GetFullPath($expected).TrimEnd('\')){throw 'Only the dedicated DevOps state directory is allowed'}
if(-not(Test-Path $StateDirectory)){throw 'Install the protected state directory first'}
$alerts=New-Object 'System.Collections.Generic.List[string]'
$drive=Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
$freePercent=[math]::Round(100*$drive.FreeSpace/$drive.Size,1)
if($freePercent -lt 15){$alerts.Add('disk_space_low')}
$serviceTask=Get-ScheduledTask -TaskName 'PayeshDataService' -ErrorAction SilentlyContinue
$taskRunning=($null -ne $serviceTask -and [string]$serviceTask.State -eq 'Running')
if(-not $taskRunning){$alerts.Add('data_service_not_running')}
$ids=@(Get-CimInstance Win32_Process -Filter "Name='node.exe'"|Where-Object {$_.ExecutablePath -like '*\PayeshDataService\node.exe'}|ForEach-Object ProcessId)
$ports=@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue|Where-Object {$ids -contains $_.OwningProcess}|Select-Object -ExpandProperty LocalPort -Unique)
$healthy=$false;$checked=0
foreach($port in ($ports|Select-Object -First 6)){
 $checked++
 try{$r=Invoke-RestMethod -Uri ('http://127.0.0.1:'+ $port +'/api/health') -Method Get -TimeoutSec 3;if($r.ok -eq $true){$healthy=$true;break}}catch{}
}
if(-not $healthy){$alerts.Add('loopback_health_failed')}
$base=Join-Path $env:ProgramData 'Payesh\data'
$backupRoots=@((Join-Path $base 'backups'),(Join-Path $base 'daily'),(Join-Path $base 'backup'))
$newest=$null;$backupCount=0
foreach($dir in $backupRoots){
 if(Test-Path $dir){
  $files=@(Get-ChildItem $dir -File -Recurse -ErrorAction SilentlyContinue|Where-Object {$_.Extension -in @('.json','.sqlite','.e2b','.zip','.gz')}|Select-Object -First 1000)
  $backupCount+=$files.Count
  $candidate=$files|Sort-Object LastWriteTimeUtc -Descending|Select-Object -First 1
  if($candidate -and (-not $newest -or $candidate.LastWriteTimeUtc -gt $newest)){$newest=$candidate.LastWriteTimeUtc}
 }
}
$ageHours=$null
if($newest){$ageHours=[math]::Round(((Get-Date).ToUniversalTime()-$newest).TotalHours,2);if($ageHours -gt 26){$alerts.Add('backup_metadata_stale')}}else{$alerts.Add('backup_not_observed')}
$recoveryVerified=$false;$recoveryAt=$null
try{$drill=Get-Content (Join-Path $StateDirectory 'offsite-restore-current.json') -Raw|ConvertFrom-Json;$recoveryAt=$drill.at;$age=([DateTimeOffset]::UtcNow-[DateTimeOffset]::Parse([string]$drill.at)).TotalDays;$recoveryVerified=($drill.ok -eq $true -and $drill.restoredRecords -gt 0 -and $drill.plaintextRemoved -eq $true -and $age -ge 0 -and $age -le 8)}catch{}
if(-not $recoveryVerified){$alerts.Add('offsite_restore_unverified_or_stale')}
# File age is not proof that a backup decrypts or restores. State it explicitly.
$report=[ordered]@{schema=1;at=(Get-Date).ToUniversalTime().ToString('o');mode='read-only';ok=($alerts.Count -eq 0);alerts=@($alerts);diskFreePercent=$freePercent;dataServiceRunning=$taskRunning;loopbackHealth=$healthy;portsChecked=$checked;backupFilesObserved=$backupCount;newestBackupAgeHours=$ageHours;backupContentsVerified=$recoveryVerified;offsiteRecoveryVerified=$recoveryVerified;lastRecoveryAt=$recoveryAt}
$old=$null;$current=Join-Path $StateDirectory 'health-current.json'
if(Test-Path $current){try{$old=Get-Content $current -Raw|ConvertFrom-Json}catch{}}
$tmp=Join-Path $StateDirectory 'health-current.partial';$report|ConvertTo-Json -Depth 4|Set-Content $tmp -Encoding UTF8;Move-Item $tmp $current -Force
$history=Join-Path $StateDirectory 'health-history.jsonl'
if((Test-Path $history) -and (Get-Item $history).Length -gt 2097152){Move-Item $history (Join-Path $StateDirectory 'health-history.previous.jsonl') -Force}
$report|ConvertTo-Json -Compress -Depth 4|Add-Content $history -Encoding UTF8
if(-not $old -or [bool]$old.ok -ne [bool]$report.ok){
 try{$type=if($report.ok){'Information'}else{'Warning'};Write-EventLog -LogName Application -Source 'PayeshDevOps' -EntryType $type -EventId 1370 -Message ('Payesh read-only health transition; codes: '+($alerts -join ', '))}catch{}
}
$report|ConvertTo-Json -Compress -Depth 4
if($report.ok){exit 0}else{exit 2}

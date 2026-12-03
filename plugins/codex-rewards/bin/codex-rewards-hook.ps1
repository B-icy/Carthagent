param(
  [Parameter(Mandatory = $true)][string]$NodePath,
  [Parameter(Mandatory = $true)][string]$CliPath,
  [Parameter(Mandatory = $true)][string]$Mode
)

$startInfo = [System.Diagnostics.ProcessStartInfo]::new()
$startInfo.FileName = $NodePath
$startInfo.Arguments = '"' + $CliPath + '" ' + $Mode
$startInfo.UseShellExecute = $false
$process = [System.Diagnostics.Process]::Start($startInfo)
$process.WaitForExit()
exit $process.ExitCode

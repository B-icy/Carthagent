param(
  [Parameter(Mandatory = $true)][string]$NodePath,
  [Parameter(Mandatory = $true)][string]$CliPath,
  [Parameter(Mandatory = $true)][string]$Mode
)

$inputFile = [System.IO.Path]::GetTempFileName()
$outputFile = [System.IO.Path]::GetTempFileName()
$errorFile = [System.IO.Path]::GetTempFileName()

try {
  $stdin = [Console]::OpenStandardInput()
  $inputWrite = [System.IO.File]::Create($inputFile)
  try {
    $stdin.CopyTo($inputWrite)
  } finally {
    $inputWrite.Dispose()
  }

  $arguments = '"' + $CliPath + '" ' + $Mode
  $process = Start-Process -FilePath $NodePath `
    -ArgumentList $arguments `
    -NoNewWindow -Wait -PassThru `
    -RedirectStandardInput $inputFile `
    -RedirectStandardOutput $outputFile `
    -RedirectStandardError $errorFile

  $outputBytes = [System.IO.File]::ReadAllBytes($outputFile)
  if ($outputBytes.Length -gt 0) {
    $stdout = [Console]::OpenStandardOutput()
    $stdout.Write($outputBytes, 0, $outputBytes.Length)
    $stdout.Flush()
  }

  $errorBytes = [System.IO.File]::ReadAllBytes($errorFile)
  if ($errorBytes.Length -gt 0) {
    $stderr = [Console]::OpenStandardError()
    $stderr.Write($errorBytes, 0, $errorBytes.Length)
    $stderr.Flush()
  }

  exit $process.ExitCode
} finally {
  Remove-Item $inputFile, $outputFile, $errorFile -Force -ErrorAction SilentlyContinue
}

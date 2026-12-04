# Generates git-ignored env.js from .env for local/server runtime defaults
$envFile = Join-Path $PSScriptRoot ".env"
$outFile = Join-Path $PSScriptRoot "env.js"

$vars = @{}
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            $k = $parts[0].Trim()
            $v = $parts[1].Trim().Trim('"').Trim("'")
            $vars[$k] = $v
        }
    }
}

$orKey = if ($vars["OPENROUTER_API_KEY"]) { $vars["OPENROUTER_API_KEY"] } elseif ($vars["OPENROUTER_API_KEY2"]) { $vars["OPENROUTER_API_KEY2"] } else { "" }
$dsKey = if ($vars["DASHSCOPE_API_KEY_NEW"]) { $vars["DASHSCOPE_API_KEY_NEW"] } else { "" }

$payload = @{
    OPENROUTER_API_KEY = $orKey
    DASHSCOPE_API_KEY  = $dsKey
} | ConvertTo-Json -Compress

Set-Content -Path $outFile -Value "window.__LERNBLITZ_ENV__ = $payload;" -Encoding UTF8
Write-Host "Generated $outFile (git-ignored)."

param([Parameter(Mandatory)][string]$Checkout)
$ErrorActionPreference = 'Stop'
$env:GIT_TERMINAL_PROMPT = '0'
$repo = 'Maurog-castros/chromeExtensionIamiko'
$log = Join-Path $PSScriptRoot 'latest.log'
function Write-Result([string]$Message) {
    $Message | Set-Content -LiteralPath $log
    Write-Output $Message
}
function Invoke-CheckedGit {
    $result = & git -C $Checkout @args
    if ($LASTEXITCODE -ne 0) { throw 'Falló la comprobación Git.' }
    return $result
}
try {
    if ((Invoke-CheckedGit remote get-url origin) -ne "https://github.com/$repo.git") { throw 'Remoto inesperado.' }
    if ((Invoke-CheckedGit branch --show-current) -ne 'main' -or (Invoke-CheckedGit status --porcelain)) {
        Write-Result 'Pausa por cambios locales o rama distinta de main.'
        exit 0
    }
    $release = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -TimeoutSec 20 -MaximumRedirection 0
    $tag = $release.tag_name
    if ($tag -notmatch '^v[0-9]+\.[0-9]+\.[0-9]+$' -or $release.prerelease -or $release.draft -or
        "iamiko-browser-agent-$tag.zip" -notin $release.assets.name) { throw 'Release sin paquete válido.' }
    $local = (Get-Content -LiteralPath (Join-Path $Checkout 'manifest.json') -Raw | ConvertFrom-Json).version
    if ([version]$tag.Substring(1) -le [version]$local) {
        Write-Result "Versión local $local. Última publicación $tag."
        exit 0
    }
    Invoke-CheckedGit fetch --no-tags origin "refs/tags/$tag" "refs/heads/main:refs/remotes/origin/main"
    $target = Invoke-CheckedGit rev-parse 'FETCH_HEAD^{commit}'
    Invoke-CheckedGit merge-base --is-ancestor $target origin/main
    Invoke-CheckedGit merge-base --is-ancestor HEAD $target
    $manifest = Invoke-CheckedGit show "${target}:manifest.json" | Out-String | ConvertFrom-Json
    if ("v$($manifest.version)" -ne $tag -or $manifest.name -ne 'IAmiko Browser Agent') { throw 'Manifiesto inesperado.' }
    if (Invoke-CheckedGit status --porcelain) { throw 'Cambios durante la comprobación.' }
    Invoke-CheckedGit merge --ff-only --no-overwrite-ignore $target
    Write-Result "Actualizado a $tag."
} catch {
    Write-Result "Error de actualización. $($_.Exception.Message)"
    exit 1
}

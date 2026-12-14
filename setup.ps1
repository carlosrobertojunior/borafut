$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$dest = Join-Path (Split-Path $source -Parent) 'BoraFut'
if (Test-Path $dest) { throw "A pasta $dest ja existe. Renomeie-a antes de executar." }
npx.cmd create-expo-app@latest $dest --template blank-typescript
if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar aplicativo Expo.' }
Push-Location $dest
try {
 npx.cmd expo install @supabase/supabase-js @react-native-async-storage/async-storage react-native-url-polyfill
 if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar dependencias.' }
 foreach ($file in @('App.tsx','src','supabase','.env.example','.gitignore','README.md')) { Copy-Item (Join-Path $source $file) -Destination $dest -Recurse -Force }
 Copy-Item .env.example .env
 Write-Host "Projeto criado em $dest. Configure .env e execute npx expo start."
} finally { Pop-Location }

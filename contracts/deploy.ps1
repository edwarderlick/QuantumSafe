param(
    [string]$PrivateKey = $env:DEPLOYER_PRIVATE_KEY
)

$ErrorActionPreference = "Stop"

if (-not $PrivateKey) {
    if (Test-Path ".env") {
        Get-Content .env | ForEach-Object {
            if ($_ -match "^\s*DEPLOYER_PRIVATE_KEY\s*=\s*(.+)$") {
                $PrivateKey = $matches[1].Trim()
            }
        }
    }
}

if (-not $PrivateKey) {
    Write-Host "[!] Error: DEPLOYER_PRIVATE_KEY is not set." -ForegroundColor Red
    Write-Host "Please set DEPLOYER_PRIVATE_KEY in .env or pass -PrivateKey <0x...>" -ForegroundColor Yellow
    exit 1
}

$env:PATH = "$HOME\.foundry\bin;" + $env:PATH
$env:DEPLOYER_PRIVATE_KEY = $PrivateKey

$deployerAddr = cast wallet address --private-key $PrivateKey
$balance = cast balance $deployerAddr --rpc-url https://rpc.testnet.qms.finance

Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  QUANTUMSAFE CONTRACT DEPLOYER - QMS TESTNET   " -ForegroundColor Cyan
Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "Deployer Address: $deployerAddr"
Write-Host "Deployer Balance: $balance wei"
Write-Host "Network RPC     : https://rpc.testnet.qms.finance"
Write-Host "Chain ID        : 19480"

if ([decimal]$balance -eq 0) {
    Write-Host "`n[!] Warning: Deployer account has 0 QMS testnet balance." -ForegroundColor Yellow
    Write-Host "Get free testnet QMS tokens at: https://faucet.testnet.qms.finance/" -ForegroundColor Yellow
    Write-Host "Paste your address: $deployerAddr" -ForegroundColor Yellow
    exit 1
}

Write-Host "`nBroadcasting deployment transactions..." -ForegroundColor Green
forge script script/Deploy.s.sol --rpc-url https://rpc.testnet.qms.finance --skip-simulation --broadcast

Write-Host "`n[✓] Deployment finished successfully!" -ForegroundColor Green


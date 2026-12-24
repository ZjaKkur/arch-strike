# Maintainer: Arch Strike Contributors
pkgname=arch-strike
pkgver=1.0.0
pkgrel=1
pkgdesc="Arch Strike Version 1 — Native GTK3 + WebKit2GTK 3D FPS (Krunker/Combat Arena style) with 44 customizable weapons, 7 modes, 6 CS/CoD maps, and CoD/GTA IV/GTA V HUDs"
arch=('any')
url="https://github.com/ZjaKkur/arch-strike"
license=('MIT')
depends=(
    'python'
    'python-gobject'
    'gtk3'
    'webkit2gtk-4.1'
    'hicolor-icon-theme'
)
makedepends=(
    'nodejs'
    'npm'
)
optdepends=(
    'pipewire-pulse: audio recomendado en Arch Linux'
    'chromium: modo ventana alternativa usando --browser'
)
source=()

build() {
    cd "$startdir"
    make build
}

check() {
    cd "$startdir"
    make test
}

package() {
    cd "$startdir"
    make DESTDIR="$pkgdir" PREFIX=/usr install
    install -Dm644 LICENSE "$pkgdir/usr/share/licenses/$pkgname/LICENSE"
}

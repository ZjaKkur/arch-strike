# Arch Strike Version 1 — Arch Linux Edition

Shooter **FPS 3D** al estilo **Krunker.io / Combat Arena**, empaquetado para correr de forma **nativa en Arch Linux** con ventana integrada (**GTK3 + WebKit2GTK-4.1**), compatible con **Wayland** y **X11**, 100% offline y optimizado también para equipos modestos como **ThinkPad T420 (Intel HD Graphics 3000)**.

## Características Principales

- **44 Armas de Fuego + 6 Cuerpo a Cuerpo + 8 Equipamientos + 3 Rachas**:
  - **Todas las 33 armas de referencia de Combat Arena**: `M4A1`, `AKM`, `AR-15`, `SS2`, `M16A4`, `SCAR-H`, `AK-15`, `M7`, `FAMAS`, `AUG`, `MP5`, `MP7`, `MPX`, `P90`, `MAC-10`, `R700`, `AWP`, `Intervención`, `SCAR SSR`, `M110 SASS`, `Mk 14 EBR`, `DBS-12`, `R870`, `AA-12`, `BM 4`, `M249`, `HAMR`, `MG 36`, `RPK-16`, `M1911`, `P320`, `Deagle`, `G18`.
  - **11 armas adicionales**: `Honey Badger`, `AS VAL`, `G36C`, `Vector .45`, `UMP-45`, `Barrett .50`, `SPAS-12`, más pistolas `USP-S`, `Five-seveN`, `Python .357` y `Shorty-12` (8 secundarias en total).
  - **Cuerpo a cuerpo / terciarias (6)**: `KA-BAR`, `Karambit`, `Mariposa`, `Katana`, `Tomahawk`, `Bastón Táctico`.
  - **Equipamiento adicional (8)**: `F1 Granada`, `Incendiaria (Molotov)`, `Semtex / C4`, `Cuchillo Arrojadizo`, `Flashbang`, `Granada de Humo`, `Aturdidora`, `Jeringa Stim`.
  - **Rachas de bajas (3)**: `Radar Personal (UAV)` `[5]`, `Dron de Mortero` `[6]`, `AC-130` `[7]`.
- **Gunsmith 3D 100% Personalizable (estilo Call of Duty)**:
  - 7 ranuras funcionales: **Mira / Óptica** (Hierro, Reflex, Holográfica, ACOG 3x, 6x, 10x, **Térmica FLIR**), **Boca** (Silenciadores, Compensador, Freno, Ocultador), **Cañón**, **Acople** (Empuñaduras, Bípode, Linterna), **Láser** (Rojo, Verde, Azul), **Cargador / Munición** (Rápido, Extendido, Tambor, **FMJ Perforante**, Punta Hueca, **Incendiaria**), **Culata**.
  - **Pintura independiente en 4 zonas** (selector RGB + paleta táctica), **14 camuflajes procedurales**, **7 acabados**, **6 retículas**, **6 colgantes 3D**, **6 colores de trazador** y **Blueprints guardados**.
- **7 Modos de Juego**:
  - **Enfrentamiento por Equipos (TDM)**
  - **Battle Royale** (cajas de botín por rareza, blindaje y tormenta que se cierra)
  - **Capturar Zonas (Dominación A / B / C)**
  - **Capturar Bandera (CTF)**
  - **Baja Confirmada** (recoger placas enemigas / denegar aliadas)
  - **Zombies** (**Solitario** o con **1–3 Bots de Apoyo**, oleadas, Caja Misteriosa, Pack-a-Punch, Perks y Power-ups)
  - **Todos contra Todos (FFA)**
- **6 Mapas Inspirados en Counter-Strike y Call of Duty**:
  - `Dust Arena` (CS Dust II), `Nuketown 2099` (CoD Nuketown), `Shipment Yard` (CoD Shipment), `Rust Foundry` (CoD MW2 Rust), `Mirage Kasbah` (CS Mirage), `Blackout Island` (Battle Royale).
- **4 Temas de HUD Seleccionables en Vivo**:
  - **Call of Duty**: Minimapa superior, salud/armadura, arma, munición, gadgets y rachas.
  - **GTA IV**: Radar circular inferior izquierdo con **anillo verde segmentado (Salud)** y **anillo azul (Armadura)** + estilo superior derecho.
  - **GTA V**: Radar rectangular inferior izquierdo con **3 barras inferiores** + rueda rápida de armas (`Alt`).
  - **Krunker Pro**: Minimalista competitivo con velocímetro `u/s`.

## Instalación en Arch Linux desde Git

### Opción 1: `makepkg` (recomendada)
```bash
git clone https://github.com/ZjaKkur/arch-strike.git
cd arch-strike
makepkg -si
```
Para desinstalar:
```bash
sudo pacman -R arch-strike
```

### Opción 2: Local en `~/.local` (sin `sudo`)
```bash
sudo pacman -S --needed git python python-gobject gtk3 webkit2gtk-4.1 nodejs npm
git clone https://github.com/ZjaKkur/arch-strike.git
cd arch-strike
chmod +x install.sh
./install.sh
```
Para desinstalar:
```bash
./install.sh --uninstall
```

## Uso por CLI
```bash
arch-strike
arch-strike --fullscreen
arch-strike --performance                  # ThinkPad T420 / Intel HD 3000
arch-strike --ultra-low                    # Máximo FPS (50% escala, 30 FPS)
arch-strike --mode zombies --zbots 2 --map nuketown_2099 --hud gta5 --quick-play
arch-strike --mode battle_royale --map blackout_island --hud gta4 --quick-play
arch-strike --list-modes
arch-strike --list-maps
arch-strike --list-huds
arch-strike --browser                      # Alternativa Chromium/Firefox
```

## Controles
| Tecla | Acción |
| --- | --- |
| `WASD` | Mover |
| `Shift` | Sprint |
| `C` / `Ctrl` | Agacharse / Slide (en carrera) |
| `Espacio` | Saltar / Slide-Hop |
| `Click Izq` | Disparar / Golpe cuerpo a cuerpo |
| `Click Der` | Apuntar (ADS / Mira telescópica / Térmica FLIR) |
| `R` | Recargar |
| `I` | Inspeccionar arma |
| `1` / `2` / `3` / Rueda | Primaria / Secundaria / Cuerpo a cuerpo |
| `Q` | Cambiar rápido a la última arma usada |
| `G` | Equipamiento Letal (Granada, Molotov, Semtex, Cuchillo) |
| `L` | Equipamiento Táctico (Flashbang, Humo, Aturdidora, Stim) |
| `F` | Encender / apagar linterna táctica |
| `E` | Recoger arma caída / Estación de suministros / Estaciones Zombies |
| `5` / `6` / `7` | Activar Rachas (UAV / Dron Mortero / AC-130) |
| `Tab` | Marcador |
| `B` / `Alt` (en HUD GTA V) | Rueda Rápida de Armas |
| `ESC` / `P` | Pausa |
| `F11` | Pantalla Completa |
| `Ctrl + Q` | Salir (ventana Arch) |

## Desarrollo y Pruebas
```bash
npm install
npm run dev     # Servidor de desarrollo Vite
make build      # Compilar dist/
make test       # Pruebas Python + verificación matemática de armas/mapas
```

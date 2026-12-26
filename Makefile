PREFIX ?= /usr
DESTDIR ?=
PYTHON ?= /usr/bin/python3
NPM ?= npm
FORCE_BUILD ?= 0

APP_DIR := $(DESTDIR)$(PREFIX)/share/arch-strike
BIN_DIR := $(DESTDIR)$(PREFIX)/bin
DESKTOP_DIR := $(DESTDIR)$(PREFIX)/share/applications
ICON_DIR := $(DESTDIR)$(PREFIX)/share/icons/hicolor/scalable/apps

.PHONY: build run run-web test install uninstall

build:
	@NEED_BUILD=0; \
	if [ ! -f dist/index.html ] || [ "$(FORCE_BUILD)" = "1" ]; then \
		NEED_BUILD=1; \
	elif [ -n "$$(find src public index.html package.json vite.config.js -newer dist/index.html 2>/dev/null)" ]; then \
		NEED_BUILD=1; \
	fi; \
	if [ "$$NEED_BUILD" = "1" ]; then \
		if [ ! -d node_modules ]; then \
			$(NPM) ci --no-audit --no-fund || $(NPM) install --no-audit --no-fund; \
		fi; \
		$(NPM) run build; \
	fi

run: build
	$(PYTHON) bin/arch-strike

run-web:
	$(NPM) run dev

test:
	PYTHONPATH=arch $(PYTHON) -m unittest discover -s tests -v
	node scripts/verify_game_data.mjs

install: build
	install -d "$(APP_DIR)/arch_strike_arch"
	install -m644 arch/arch_strike_arch/*.py "$(APP_DIR)/arch_strike_arch/"
	rm -rf "$(APP_DIR)/app"
	install -d "$(APP_DIR)/app"
	cp -r dist/. "$(APP_DIR)/app/"
	install -Dm755 bin/arch-strike "$(BIN_DIR)/arch-strike"
	install -Dm644 assets/arch-strike.desktop "$(DESKTOP_DIR)/arch-strike.desktop"
	install -Dm644 assets/arch-strike.svg "$(ICON_DIR)/arch-strike.svg"

uninstall:
	rm -f "$(BIN_DIR)/arch-strike"
	rm -f "$(DESKTOP_DIR)/arch-strike.desktop"
	rm -f "$(ICON_DIR)/arch-strike.svg"
	rm -rf "$(APP_DIR)"

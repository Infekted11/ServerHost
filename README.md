# Server Host

Electron desktop controls for `/Users/oscarmolina/Desktop/testServer`.

Open `Launch Server Host.command`, or open the packaged `dist/Server Host-darwin-arm64/Server Host.app`.
For development, run `npm install` then `npm start`. Build the macOS app with `npm run package`.

Edit the server directory, server JAR, Java executable, log directory, and memory allocation. Browse buttons use native file/folder pickers. Start saves pending configuration and launches Java in the chosen server directory. Stop sends Paper's `stop` command so the world saves. Closing the app while running offers to stop and quit, and waits for the process to exit.

Live output is saved to a separate timestamped log file for each session. Clear only clears the visible console. Commands are sent to the server's standard input. Configuration is saved in Electron's Application Support directory.

First start: Paper may download its runtime and create server files. If Paper requests EULA acceptance, review https://aka.ms/MinecraftEULA and edit `eula.txt` in the server directory yourself. The host never accepts it automatically.

`npm test` checks lifecycle behavior with an isolated fake server and does not launch or modify the real test server.

## Network, appearance, and files

Settings includes the Paper server port, external port, bind address, and automatic UPnP forwarding. Save while stopped. Forwarding starts when Paper reports ready, renews a 20-minute temporary TCP lease, and removes the rule on server stop or app exit. Your router must support and enable UPnP. A successful mapping does not verify public reachability through ISP NAT or the Mac firewall. No permanent leases are requested. The app reports router errors and avoids replacing another application's known mapping.

Appearance offers a custom accent color and brightness from dark to light, with live preview and saved preferences. It does not change display brightness.

Directory browses the selected server folder, creates folders, and edits supported text/configuration files up to 512 KB while stopped. File edits preserve the prior version as `.server-host.bak` and detect concurrent disk changes.

The left sidebar detects plugin names and versions from installed JAR descriptors, lists their configuration files, and opens them in the same editor. If a plugin bundles `config.yml`, Create default config explicitly extracts it without overwriting an existing file. Plugins with no configuration show an empty state. Refresh rescans plugins and configs.

Tests use isolated files and simulated UPnP clients. Run `npx electron smoke.cjs` for the Electron UI smoke test. The smoke test does not launch the real server or alter the router.

## Online players

The Players stat shows online players out of the server's maximum slots. Click it for usernames, front-facing full-body skins, and server-reported ping in milliseconds. The popup updates every two seconds and retains loaded skin images between updates.

Server Host installs its bundled `server-host-bridge.jar` into the selected server's plugins folder before Start. The Paper helper snapshots the complete player list, UUIDs, texture URLs, and `Player.getPing()` values into `plugins/ServerHostBridge/players.json`; it opens no network endpoint and has no commands. Paper must start with the helper installed. Stale/missing telemetry is shown as unavailable rather than inventing a count. Shutdown clears the online state.

Skin textures are fetched from Mojang's textures.minecraft.net host, cached in memory, and rendered locally as front views with classic/slim arms and outer layers. If a texture cannot be obtained, the player and ping still display with a Skin unavailable label. No third-party skin-rendering service is used.

The helper source is in `bridge/` and builds independently with its Maven wrapper and Java 25. `npm run bridge` builds and refreshes the bundled JAR. Build it before packaging after changing Java source.

## Live UI development

Run `npm run dev` in this folder. CSS updates immediately without reloading the window; changes to HTML and renderer JavaScript reload the interface while leaving the server process running. Main-process, preload, and Java helper changes require restarting the app (and rebuilding the helper when applicable).

## Explorer and dashboard

Directory has a saved List/Icons view toggle. List view expands folders in place with disclosure chevrons and file-type icons. Icon view shows exactly three columns; click a folder to enter it and use Back or the breadcrumbs to return. Switching modes keeps unsaved file text intact. Search filters the current folder and loaded expanded branches in list view.

Configuration now lives in Settings. Console pairs its scrolling log with CPU, resident memory, and server-volume disk graphs. Metrics refresh every two seconds with a two-minute history; CPU uses the Java process (`100%` is one CPU core), memory shows process RSS alongside the configured heap limit, and disk shows space on the volume containing the server. The console and graphs fill the available window height and resize together.

The five compact stats sit beside a square Play/Stop button. Starting and stopping use a yellow loading state, with accessible labels and tooltips.

# Server Host

Run a Paper Minecraft server from your desktop. Choose the folder where your world already lives, start Java, and watch the console and resource graphs together. When everyone logs off, **Stop** asks Paper to save the world before closing.

[Download](https://github.com/Infekted11/ServerHost/releases/latest) · [Setup guide](https://serverhost.oscarm.dev/guide/) · [Report an issue](https://github.com/Infekted11/ServerHost/issues)

## Your first session

1. Run the Windows x64 EXE or open the macOS DMG for Apple silicon (arm64) or Intel (x64) and drag Server Host into Applications. These builds lack publisher certificates and Apple notarization. Your operating system may block them.
2. Install Java compatible with your [Paper build](https://papermc.io/downloads/paper). For a new world, put the Paper JAR in its own folder. For an existing world, stop any other server process and back up the folder first.
3. In **Settings**, choose that folder. Server Host finds Java and the JAR automatically. If several JARs are present, select the one to run. The default memory allocation is 4 GB.
4. Press **Start**. If Paper stops for the [Minecraft EULA](https://aka.ms/MinecraftEULA), review it and edit the generated eula.txt yourself if you agree. Start again.
5. Wait for Paper to report ready, then join from Minecraft Java Edition on the same computer using **localhost**.

## While the world is running

- **Console** sends commands directly to Paper. Try `list`. Clearing the screen leaves the session log in `.server-host/logs`.
- **Map and players** use the bundled ServerHostBridge plugin for live information. Check the console for compatibility messages if those views are empty.
- **Directory** lets you inspect plugin settings and server files. Stop before editing. The editor saves the previous version as a `.server-host.bak` file. Keep separate world backups.
- **Automations** can run recurring server commands. Test a command manually before scheduling it.
- **Network** offers Playit or temporary UPnP forwarding. Configure the allowlist before sharing a friends-only world.

## Updates

Server Host checks GitHub’s latest stable release at startup. Open **Settings → Server Host updates** to check again. Stop the server and click **Update** to download the matching installer. The app checks its SHA-256 digest against GitHub, opens it and quits. Finish the Windows wizard or replace the app in Applications on macOS. Your Paper JAR and worlds stay in the selected folder.

## Development

Use Node.js 24 on Windows or macOS. The bridge JAR is included, so desktop development does not require Maven.

```sh
npm ci
npm test
npm run test:playit-ui
npm start
```

Use `npm run dev` for renderer reloads and `npm run package` for a local installer in `dist/`. Tests use isolated fixtures. To rebuild the bridge with JDK 25 and Maven, run `mvn -f bridge/pom.xml package` and copy the resulting versioned JAR to `bridge/server-host-bridge.jar`.

## Publishing

Bump the package and lockfile versions together with `npm version patch`, then push main and the matching vX.Y.Z tag. [Desktop release](.github/workflows/release.yml) runs tests, builds three installers and publishes them together with SHA256SUMS. Keep asset names in sync with `updates.cjs`. The website uses the static `docs/` directory.

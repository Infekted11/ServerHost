package local.serverhost.bridge;

import com.google.gson.Gson;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

public final class ServerHostBridge extends JavaPlugin {
    private final Gson gson = new Gson();
    private final ExecutorService writer = Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, "ServerHostBridge-writer"); t.setDaemon(true); return t; });
    private final AtomicBoolean writing = new AtomicBoolean();
    private Path output;
    private TerrainAtlas atlas;
    private final Map<String, Map<String, Object>> terrain = new LinkedHashMap<>();
    private final Map<String, Long> terrainTimes = new HashMap<>();

    private List<Map<String, Object>> terrainSnapshot() {
        // Bounded live overlay only. TerrainAtlas retains and imports the complete
        // saved world independently of player vicinity and this update budget.
        Map<String, org.bukkit.Chunk> candidates = new LinkedHashMap<>();
        for (int radius = 0; radius <= 4; radius++) {
            for (Player player : getServer().getOnlinePlayers()) {
                var world = player.getWorld();
                int cx = player.getLocation().getBlockX() >> 4, cz = player.getLocation().getBlockZ() >> 4;
                for (int dx = -radius; dx <= radius; dx++) for (int dz = -radius; dz <= radius; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) != radius || candidates.size() >= 256) continue;
                    int x = cx + dx, z = cz + dz;
                    if (world.isChunkLoaded(x, z)) candidates.put(world.getUID() + ":" + x + ":" + z, world.getChunkAt(x, z));
                }
            }
        }
        terrain.keySet().retainAll(candidates.keySet()); terrainTimes.keySet().retainAll(candidates.keySet());
        var ordered = new ArrayList<>(candidates.keySet());
        ordered.sort(Comparator.comparingLong(key -> terrainTimes.getOrDefault(key, 0L)));
        int budget = 8;
        for (String key : ordered) {
            if (budget-- <= 0) break;
            var chunk = candidates.get(key); var world = chunk.getWorld();
            var snapshot = chunk.getChunkSnapshot(true, false, false);
            atlas.refresh(world.getUID(), snapshot, world.getMinHeight(), world.getMaxHeight(), world.getEnvironment() == org.bukkit.World.Environment.NETHER);
            StringBuilder pixels = new StringBuilder(1536);
            for (int z = 0; z < 16; z++) for (int x = 0; x < 16; x++) {
                int rgb = TerrainAtlas.pixel(snapshot,x,z,world.getMinHeight(),world.getMaxHeight(),world.getEnvironment()==org.bukkit.World.Environment.NETHER);
                String hex = Integer.toHexString(rgb);
                pixels.append("0".repeat(6 - hex.length())).append(hex);
            }
            terrain.put(key, Map.of("world", world.getName(), "x", chunk.getX() * 16, "z", chunk.getZ() * 16, "pixels", pixels.toString()));
            terrainTimes.put(key, System.currentTimeMillis());
        }
        return new ArrayList<>(terrain.values());
    }

    @Override public void onEnable() {
        output = getDataFolder().toPath().resolve("players.json");
        atlas = new TerrainAtlas(this); atlas.start();
        // Run after plugin startup, including Chunky's own continue-on-restart callback.
        getServer().getScheduler().runTaskLater(this, this::startBorder, 20L);
        getServer().getScheduler().runTaskTimer(this, () -> {
            // Bukkit player data is collected on the server thread; only disk I/O is asynchronous.
            if (!writing.compareAndSet(false, true)) return;
            String json = snapshot(true);
            writer.execute(() -> { try { write(json); } finally { writing.set(false); } });
        }, 1L, 40L);
    }
    private void startBorder() {
        var plugin = getServer().getPluginManager().getPlugin("Chunky");
        if (plugin == null || !plugin.isEnabled()) return;
        var command = getServer().getPluginCommand("chunky:chunky");
        if (command == null || command.getPlugin() != plugin) {
            getLogger().warning("Chunky detected, but its command is unavailable; automatic generation was skipped.");
            return;
        }
        try {
            var world = getServer().getWorlds().getFirst();
            if (atlas.cached(world)) { getLogger().info("Saved map matches world border. Skipping Chunky."); return; }
            var border = world.getWorldBorder();
            double radius = border.getSize()/2;
            if (radius >= 29999984 || radius <= 0) return;
            var center = border.getCenter();
            var sender = getServer().getConsoleSender();
            String key = world.getKey().toString();
            getLogger().info("Chunky world border selection " + key + " radius " + radius);
            command.execute(sender, "chunky", new String[]{"start", key, "square",
                Double.toString(center.getX()), Double.toString(center.getZ()), Double.toString(radius)});
        } catch (Exception error) {
            getLogger().warning("Chunky border generation failed: " + error.getMessage());
        }
    }
    @Override public boolean onCommand(org.bukkit.command.CommandSender sender, org.bukkit.command.Command command, String label, String[] args) {
        // Only the local console can dispatch automation commands.
        if (!(sender instanceof org.bukkit.command.ConsoleCommandSender) || args.length != 2 || !args[0].matches("[a-f0-9-]{36}")) return true;
        String result = "ERROR";
        try {
            String value = new String(Base64.getDecoder().decode(args[1]), java.nio.charset.StandardCharsets.UTF_8);
            if (value.isBlank() || value.length() > 1000 || value.contains("\n") || value.contains("\r") || value.startsWith("serverhostrun ") || value.startsWith("serverhostbridge:")) throw new IllegalArgumentException("Invalid automation command");
            if (getServer().dispatchCommand(getServer().getConsoleSender(), value)) result = "OK";
        } catch (Exception error) { getLogger().warning("Automation command failed: " + error.getMessage()); }
        getLogger().info("SERVERHOST_ACTION " + args[0] + " " + result);
        return true;
    }
    private String snapshot(boolean online) {
        List<Map<String, Object>> players = new ArrayList<>();
        if (online) for (Player player : getServer().getOnlinePlayers()) {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("uuid", player.getUniqueId().toString());
            entry.put("name", player.getName());
            entry.put("ping", Math.max(0, player.getPing()));
            var location = player.getLocation();
            entry.put("position", Map.of("world", player.getWorld().getName(), "x", location.getX(), "y", location.getY(), "z", location.getZ(), "yaw", location.getYaw()));
            var textures = player.getPlayerProfile().getTextures();
            entry.put("skinUrl", textures.getSkin() == null ? null : textures.getSkin().toString());
            entry.put("slim", textures.getSkinModel().name().equals("SLIM"));
            players.add(entry);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("schema", 1); result.put("updatedAt", System.currentTimeMillis());
        result.put("online", online); result.put("max", getServer().getMaxPlayers()); result.put("players", players);
        result.put("terrain", online ? terrainSnapshot() : List.of());
        return gson.toJson(result);
    }
    private void write(String json) {
        try {
            Files.createDirectories(output.getParent());
            Path temporary = output.resolveSibling("players.json.tmp");
            Files.writeString(temporary, json);
            try { Files.move(temporary, output, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE); }
            catch (AtomicMoveNotSupportedException e) { Files.move(temporary, output, StandardCopyOption.REPLACE_EXISTING); }
        } catch (Exception e) { getLogger().warning("Could not write player statistics: " + e.getMessage()); }
    }
    @Override public void onDisable() {
        if (atlas != null) atlas.close();
        if (output == null) return;
        String finalSnapshot = snapshot(false);
        writer.execute(() -> write(finalSnapshot)); writer.shutdown();
        try { if (!writer.awaitTermination(2, TimeUnit.SECONDS)) writer.shutdownNow(); }
        catch (InterruptedException e) { writer.shutdownNow(); Thread.currentThread().interrupt(); }
    }
}



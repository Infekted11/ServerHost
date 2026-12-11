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

    @Override public void onEnable() {
        output = getDataFolder().toPath().resolve("players.json");
        getServer().getScheduler().runTaskTimer(this, () -> {
            // Bukkit player data is collected on the server thread; only disk I/O is asynchronous.
            if (!writing.compareAndSet(false, true)) return;
            String json = snapshot(true);
            writer.execute(() -> { try { write(json); } finally { writing.set(false); } });
        }, 1L, 40L);
    }
    private String snapshot(boolean online) {
        List<Map<String, Object>> players = new ArrayList<>();
        if (online) for (Player player : getServer().getOnlinePlayers()) {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("uuid", player.getUniqueId().toString());
            entry.put("name", player.getName());
            entry.put("ping", Math.max(0, player.getPing()));
            var textures = player.getPlayerProfile().getTextures();
            entry.put("skinUrl", textures.getSkin() == null ? null : textures.getSkin().toString());
            entry.put("slim", textures.getSkinModel().name().equals("SLIM"));
            players.add(entry);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("schema", 1); result.put("updatedAt", System.currentTimeMillis());
        result.put("online", online); result.put("max", getServer().getMaxPlayers()); result.put("players", players);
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
        if (output == null) return;
        String finalSnapshot = snapshot(false);
        writer.execute(() -> write(finalSnapshot)); writer.shutdown();
        try { if (!writer.awaitTermination(2, TimeUnit.SECONDS)) writer.shutdownNow(); }
        catch (InterruptedException e) { writer.shutdownNow(); Thread.currentThread().interrupt(); }
    }
}

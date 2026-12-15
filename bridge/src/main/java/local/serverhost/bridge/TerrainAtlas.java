package local.serverhost.bridge;

import org.bukkit.World;
import org.bukkit.ChunkSnapshot;
import org.bukkit.plugin.java.JavaPlugin;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.nio.file.*;
import java.nio.ByteBuffer;
import java.io.RandomAccessFile;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Persistent region images. Transparent pixels represent chunks not mapped yet. */
final class TerrainAtlas {
    private final JavaPlugin plugin;
    private final Path root;
    private final ExecutorService io = Executors.newSingleThreadExecutor(r -> { var t = new Thread(r, "ServerHost-atlas"); t.setDaemon(true); return t; });
    private final Queue<Region> regions = new ArrayDeque<>();
    private final Queue<int[]> missing = new ConcurrentLinkedQueue<>();
    private final AtomicBoolean busy = new AtomicBoolean();
    private volatile boolean closed;
    private long nextScan;
    private UUID primary;
    private int left, top, width;
    private boolean exported;
    private record Region(UUID world, Path file, int x, int z) {}

    TerrainAtlas(JavaPlugin plugin) { this.plugin = plugin; root = plugin.getDataFolder().toPath().resolve("atlas"); }
    private String signature;
    boolean cached(World world) {
        var border=world.getWorldBorder();
        var center=border.getCenter();
        signature=center.getX()+","+center.getZ()+","+border.getSize();
        Path dir=root.resolve(world.getUID().toString());
        try {
            exported=Files.isRegularFile(dir.resolve("world-map.png")) && Files.readString(dir.resolve("border.txt")).trim().equals(signature);
        } catch(java.io.IOException ignored) { exported=false; }
        return exported;
    }
    void start() {
        if(cached(plugin.getServer().getWorlds().getFirst())) return;
        plugin.getServer().getScheduler().runTaskTimer(plugin, this::step, 40L, 2L);
    }
    private void step() {
        if (closed || !busy.compareAndSet(false, true)) return;
        if (!missing.isEmpty()) {
            var point = missing.poll();
            // The region at the head owns the queued chunk coordinates.
            var region = regions.peek(); var world = region == null ? null : plugin.getServer().getWorld(region.world());
            if (world == null) { missing.clear(); busy.set(false); return; }
            final World selected = world;
            // false is essential: never generate a chunk while importing the atlas.
            selected.getChunkAtAsync(point[0], point[1], false).whenComplete((chunk, error) -> {
                if (closed) { busy.set(false); return; }
                plugin.getServer().getScheduler().runTask(plugin, () -> {
                    if (error != null || chunk == null) { busy.set(false); return; }
                    var snapshot = chunk.getChunkSnapshot(true, false, false);
                    UUID worldId = selected.getUID();
                    int min = selected.getMinHeight(), max = selected.getMaxHeight(); boolean nether = selected.getEnvironment() == World.Environment.NETHER;
                    io.execute(() -> { try { save(worldId, snapshot, min, max, nether); } catch (Exception e) { warn(e); } finally { busy.set(false); } });
                });
            });
            return;
        }
        if (regions.isEmpty() && System.currentTimeMillis() < nextScan) { busy.set(false); return; }
        var main = plugin.getServer().getWorlds().getFirst();
        primary = main.getUID();
        var border = main.getWorldBorder();
        width = (int)Math.round(border.getSize());
        left = (int)Math.round(border.getCenter().getX()-border.getSize()/2);
        top = (int)Math.round(border.getCenter().getZ()-border.getSize()/2);
        var worlds = plugin.getServer().getWorlds().stream().map(w -> Map.<String, Object>of("id", w.getUID().toString(), "name", w.getName(), "folder", w.getWorldFolder().toPath())).toList();
        io.execute(() -> {
            try {
                if (regions.isEmpty() && System.currentTimeMillis() >= nextScan) {
                    Files.createDirectories(root);
                    var metadata = worlds.stream().map(w -> Map.of("id", w.get("id"), "name", w.get("name"))).toList();
                    atomic(root.resolve("worlds.json"), new com.google.gson.Gson().toJson(metadata).getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    for (var world : worlds) try (var paths = Files.walk((Path)world.get("folder"), 4)) {
                        paths.filter(p -> p.getParent() != null && p.getParent().getFileName().toString().equals("region") && p.getFileName().toString().matches("r\\.-?\\d+\\.-?\\d+\\.mca")).forEach(p -> {
                            var parts = p.getFileName().toString().split("\\.");
                            regions.add(new Region(UUID.fromString((String)world.get("id")), p, Integer.parseInt(parts[1]), Integer.parseInt(parts[2])));
                        });
                    }
                    nextScan = System.currentTimeMillis() + 60000;
                } else if (!regions.isEmpty()) {
                    // The previous region is fully imported before advancing.
                    regions.remove();
                }
                while (!regions.isEmpty() && missing.isEmpty()) {
                    var region = regions.peek();
                    try {
                        var img = read(root, region.world(), region.x(), region.z());
                        var points = unmapped(region.file(), img, region.x(), region.z());
                        if (primary.equals(region.world()) && !points.isEmpty()) {
                            if (img == null) img = new BufferedImage(512,512,2);
                            if (BorderMap.region(region.file(),img)>0)
                                BorderMap.write(img,root.resolve(primary.toString()).resolve("r."+region.x()+"."+region.z()+".png"));
                            points = unmapped(region.file(),img,region.x(),region.z());
                        }
                        missing.addAll(points);
                    }
                    catch (Exception error) { warn(error); }
                    if (missing.isEmpty()) regions.remove();
                    if (closed) return;
                }
                if (!exported && regions.isEmpty() && width>0 && width<=10000) {
                    var dest=root.resolve(primary.toString());
                    if (BorderMap.complete(dest,left,top,width)) {
                        BorderMap.export(dest,left,top,width);
                        atomic(dest.resolve("border.txt"),signature.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        exported=true; nextScan=Long.MAX_VALUE;
                    }
                }
            } catch (Exception error) { warn(error); } finally { busy.set(false); }
        });
    }
    void refresh(UUID world, ChunkSnapshot snapshot, int min, int max, boolean nether) {
        if (!closed) io.execute(() -> { try { save(world, snapshot, min, max, nether); } catch (Exception e) { warn(e); } });
    }
    static List<int[]> unmapped(Path path, BufferedImage image, int rx, int rz) throws Exception {
        var result = new ArrayList<int[]>();
        try (var file = new RandomAccessFile(path.toFile(), "r")) {
            if (file.length() < 4096) return result;
            byte[] header = new byte[4096]; file.readFully(header); var locations = ByteBuffer.wrap(header);
            for (int i = 0; i < 1024; i++) {
                int location = locations.getInt(), x = i % 32, z = i / 32;
                if ((location >>> 8) >= 2 && (location & 255) != 0 && (image == null || (image.getRGB(x * 16 + 8, z * 16 + 8) >>> 24) == 0)) result.add(new int[] { rx * 32 + x, rz * 32 + z });
            }
        }
        return result;
    }
    private static BufferedImage read(Path root, UUID world, int x, int z) throws java.io.IOException {
        var path = root.resolve(world.toString()).resolve("r." + x + "." + z + ".png");
        return Files.exists(path) ? ImageIO.read(path.toFile()) : null;
    }
    private void save(UUID world, ChunkSnapshot snapshot, int min, int max, boolean nether) throws Exception {
        save(root, world, snapshot, min, max, nether);
    }
    static int surface(ChunkSnapshot snapshot,int x,int z,int min,int max,boolean nether) {
        int y=Math.max(min,Math.min(max-1,snapshot.getHighestBlockYAt(x,z)));
        if(nether){
            y=Math.min(y,120);
            while(y>min && !snapshot.getBlockType(x,y,z).isAir())y--;
        } else if(min<y) {
            for(int above=Math.min(max-1,y+4);above>y;above--)
                if(!snapshot.getBlockType(x,above,z).isAir())return above;
        }
        while(y>min && snapshot.getBlockType(x,y,z).isAir())y--;
        return y;
    }
    static int pixel(ChunkSnapshot snapshot,int x,int z,int min,int max,boolean nether) {
        int y=surface(snapshot,x,z,min,max,nether);
        int north=z==0?y:surface(snapshot,x,z-1,min,max,nether);
        int c=BorderMap.color(snapshot.getBlockType(x,y,z).name().toLowerCase(Locale.ROOT));
        double shade=.9+Math.clamp((y-north)*.065,-.22,.1);
        return ((int)((c>>16)*shade)<<16)|((int)((c>>8&255)*shade)<<8)|(int)((c&255)*shade);
    }
    static void save(Path root, UUID world, ChunkSnapshot snapshot, int min, int max, boolean nether) throws Exception {
        int cx = snapshot.getX(), cz = snapshot.getZ(), rx = cx >> 5, rz = cz >> 5;
        BufferedImage image = read(root, world, rx, rz);
        if (image == null) image = new BufferedImage(512, 512, BufferedImage.TYPE_INT_ARGB);
        for (int z = 0; z < 16; z++) for (int x = 0; x < 16; x++) {
            int rgb = 0xff000000 | pixel(snapshot,x,z,min,max,nether);
            image.setRGB(Math.floorMod(cx, 32) * 16 + x, Math.floorMod(cz, 32) * 16 + z, rgb);
        }
        var bytes = new java.io.ByteArrayOutputStream(); ImageIO.write(image, "png", bytes);
        atomic(root.resolve(world.toString()).resolve("r." + rx + "." + rz + ".png"), bytes.toByteArray());
    }
    private static void atomic(Path target, byte[] bytes) throws Exception {
        Files.createDirectories(target.getParent()); var temp = target.resolveSibling(target.getFileName() + ".tmp"); Files.write(temp, bytes);
        try { Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE); }
        catch (AtomicMoveNotSupportedException e) { Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING); }
    }
    private void warn(Exception e) { plugin.getLogger().warning("Terrain atlas: " + e.getMessage()); }
    void close() { closed = true; io.shutdown(); try { io.awaitTermination(2, TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
}



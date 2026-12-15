package local.serverhost.bridge;

import java.nio.file.*;
import java.nio.ByteBuffer;
import java.awt.image.BufferedImage;
import java.lang.reflect.Proxy;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.bukkit.ChunkSnapshot;
import org.bukkit.Material;
import org.bukkit.Color;
import org.bukkit.block.data.BlockData;

public final class TerrainAtlasTest {
    public static void main(String[] args) throws Exception {
        Path root = Files.createTempDirectory("atlas-test-");
        try {
            byte[] header = new byte[8192]; ByteBuffer.wrap(header).putInt(0, (2 << 8) | 1).putInt(4, (3 << 8) | 1);
            Path region = root.resolve("r.-1.2.mca"); Files.write(region, header);
            var missing = TerrainAtlas.unmapped(region, null, -1, 2);
            check(missing.size() == 2, "only occupied chunks should be imported");
            check(missing.getFirst()[0] == -32 && missing.getFirst()[1] == 64, "negative region coordinates");
            var image = new BufferedImage(512, 512, BufferedImage.TYPE_INT_ARGB); image.setRGB(8, 8, 0xff000000);
            check(TerrainAtlas.unmapped(region, image, -1, 2).size() == 1, "already mapped chunks should not refresh during import");
            var block = (BlockData)Proxy.newProxyInstance(BlockData.class.getClassLoader(), new Class<?>[]{BlockData.class}, (p, method, values) -> method.getName().equals("getMapColor") ? Color.fromRGB(100, 150, 200) : null);
            UUID world = UUID.randomUUID();
            for (int cx : new int[]{-32, -31}) {
                var snapshot = (ChunkSnapshot)Proxy.newProxyInstance(ChunkSnapshot.class.getClassLoader(), new Class<?>[]{ChunkSnapshot.class}, (p, method, values) -> switch(method.getName()) {
                    case "getX" -> cx; case "getZ" -> 64; case "getHighestBlockYAt" -> 64;
                    case "getBlockType" -> Material.STONE; case "getBlockData" -> block; default -> null;
                });
                TerrainAtlas.save(root, world, snapshot, 64, 320, false);
            }
            var saved = ImageIO.read(root.resolve(world.toString()).resolve("r.-1.2.png").toFile());
            check((saved.getRGB(8, 8) >>> 24) == 255 && (saved.getRGB(24, 8) >>> 24) == 255, "writing a second chunk must retain the first");
            check(saved.getRGB(40, 8) == 0, "never loaded chunks must stay transparent");
            check(TerrainAtlas.unmapped(region, saved, -1, 2).isEmpty(), "restart must reuse the persisted atlas");
            System.out.println("Terrain atlas passed: saved-chunk discovery, negative coordinates, persistence, transparent holes, import skips mapped chunks.");
        } finally { try (var files = Files.walk(root)) { for (var file : files.sorted(java.util.Comparator.reverseOrder()).toList()) Files.delete(file); } }
    }
    private static void check(boolean value, String message) { if (!value) throw new AssertionError(message); }
}

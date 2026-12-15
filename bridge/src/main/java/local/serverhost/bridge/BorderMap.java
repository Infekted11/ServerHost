package local.serverhost.bridge;

import java.awt.image.BufferedImage;
import java.nio.*;
import java.nio.file.*;
import java.util.*;
import java.util.zip.*;
import java.io.*;
import javax.imageio.ImageIO;

public class BorderMap {
    static int color(String name) {
        String n=name.replace("minecraft:","");
        if(n.contains("water")||n.contains("kelp")||n.contains("seagrass"))return 0x396abe;
        if(n.contains("leaves")||n.contains("vine"))return 0x407036;
        if(n.contains("grass")||n.contains("moss")||n.contains("fern"))return 0x83ab49;
        if(n.contains("snow")||n.contains("quartz"))return 0xf4f7ff;
        if(n.contains("ice"))return 0x96c9ef;
        if(n.contains("sand")&&!n.contains("red"))return 0xe9d79c;
        if(n.contains("lava"))return 0xff681a;
        if(n.contains("log")||n.contains("wood")||n.contains("planks"))return 0xa58253;
        if(n.contains("dirt")||n.contains("mud")||n.contains("path"))return 0x906744;
        if(n.contains("terracotta")||n.contains("red_sand"))return 0xbf693f;
        if(n.contains("deepslate"))return 0x51515a;
        return 0x93918c;
    }
    static String string(ByteBuffer b){
        int len=Short.toUnsignedInt(b.getShort()), pos=b.position();
        b.position(pos+len);
        return new String(b.array(),pos,len,java.nio.charset.StandardCharsets.UTF_8);
    }
    static class Section {int y; int[] colors; ByteBuffer data;}
    static class Chunk {
        Section[] sections=new Section[24]; ByteBuffer heights; boolean full;
        void tag(ByteBuffer b,int type,String key,Section s,int depth){
            if(depth>64)throw new IllegalArgumentException();
            switch(type){
                case 1 -> {byte v=b.get();if(s!=null&&key.equals("Y"))s.y=v;}
                case 2 -> b.getShort();
                case 3,5 -> b.getInt();
                case 4,6 -> b.getLong();
                case 7,11,12 -> {
                    int len=Math.multiplyExact(b.getInt(),type==7?1:type==11?4:8);
                    if(key.equals("WORLD_SURFACE")) heights=b.slice(b.position(),len);
                    if(s!=null&&key.equals("data"))s.data=b.slice(b.position(),len);
                    b.position(b.position()+len);
                }
                case 8 -> {String v=string(b);if(key.equals("Status"))full=v.equals("minecraft:full")||v.equals("full");}
                case 9 -> {
                    int t=b.get(),len=b.getInt();
                    if(len<0||len>1000000)throw new IllegalArgumentException();
                    if(key.equals("palette")&&s!=null&&t==8){s.colors=new int[len];for(int j=0;j<len;j++)s.colors[j]=color(string(b));return;}
                    if(key.equals("palette")&&s!=null&&t==10)s.colors=new int[len];
                    for(int i=0;i<len;i++){
                        if(key.equals("sections")){
                            Section sec=new Section();tag(b,t,"",sec,depth+1);
                            if(sec.y>=-4&&sec.y<20)sections[sec.y+4]=sec;
                        }else if(key.equals("palette")&&s!=null&&t==10){
                            for(int k=b.get();k!=0;k=b.get()){
                                String n=string(b);
                                if(k==8&&(n.equals("id")||n.equals("Name")||n.isEmpty()))s.colors[i]=color(string(b));
                                else tag(b,k,"",null,depth+1);
                            }
                        }else tag(b,t,"",null,depth+1);
                    }
                }
                case 10 -> {
                    for(int t=b.get();t!=0;t=b.get()){
                        String n=string(b);
                        tag(b,t,n,n.equals("block_states")||n.equals("Y")||n.equals("palette")||n.equals("data")?s:null,depth+1);
                    }
                }
                default -> throw new IllegalArgumentException();
            }
        }
        int packed(ByteBuffer buf,int i,int bits){
            int per=64/bits;
            return (int)(buf.getLong(i/per*8) >>> (i%per*bits)) & ((1<<bits)-1);
        }
        boolean paint(ByteBuffer b,BufferedImage img,int x,int z){
            int t=b.get();string(b);tag(b,t,"",null,0);
            if(!full||heights==null)return false;
            int[] pixels=new int[256];
            for(int i=0;i<256;i++){
                int h=packed(heights,i,9)-1;
                if(h<0){pixels[i]=0xff151719;continue;}
                Section s=sections[h/16];
                int idx=s.colors.length==1?0:packed(s.data,(h%16)*256+i,Math.max(4,32-Integer.numberOfLeadingZeros(s.colors.length-1)));
                int c=s.colors[idx];
                double shade=.9+Math.clamp((h+1-packed(heights,i>=16?i-16:i,9))*.065,-.22,.1);
                pixels[i]=0xff000000|((int)((c>>16)*shade)<<16)|((int)((c>>8&255)*shade)<<8)|(int)((c&255)*shade);
            }
            img.setRGB(x,z,16,16,pixels,0,16);return true;
        }
    }
    static int region(Path file, BufferedImage img)throws IOException{
        byte[] bytes=Files.readAllBytes(file),raw=new byte[4194304];
        ByteBuffer b=ByteBuffer.wrap(bytes); Inflater inflater=new Inflater();int count=0;
        try{
            for(int i=0;i<1024;i++){
                int off=(b.getInt(i*4)>>>8)*4096,x=i%32*16,z=i/32*16;
                if(off<8192||img.getRGB(x,z)!=0)continue;
                try{
                    if(b.get(off+4)!=2)continue;
                    inflater.reset();inflater.setInput(bytes,off+5,b.getInt(off)-1);
                    int n=inflater.inflate(raw);
                    if(inflater.finished()&&new Chunk().paint(ByteBuffer.wrap(raw,0,n),img,x,z))count++;
                }catch(RuntimeException|DataFormatException ignored){  }
            }
        }finally{inflater.end();}
        return count;
    }
    static void write(BufferedImage img,Path out)throws IOException{
        Files.createDirectories(out.getParent());
        Path tmp=Files.createTempFile(out.getParent(),"render-",".tmp");
        try{ ImageIO.write(img,"png",tmp.toFile());Files.move(tmp,out,StandardCopyOption.REPLACE_EXISTING); }
        finally{Files.deleteIfExists(tmp);}
    }
    public static void main(String[] args)throws Exception{
        Path source=Path.of(args[0]),dest=Path.of(args[1]);
        int left=Integer.parseInt(args[2]),top=Integer.parseInt(args[3]),size=Integer.parseInt(args[4]);
        var files=new ArrayList<Path>();
        for(int x=left>>9;x<=(left+size-1)>>9;x++)for(int z=top>>9;z<=(top+size-1)>>9;z++)
            files.add(source.resolve("r."+x+"."+z+".mca"));
        var done=new java.util.concurrent.atomic.AtomicInteger();
        files.parallelStream().forEach(p->{
            try{
                var img=new BufferedImage(512,512,2);
                int n=region(p,img);
                write(img,dest.resolve(p.getFileName().toString().replace(".mca",".png")));
                if(done.incrementAndGet()%50==0)System.out.println(done+" regions, last "+n+" chunks");
            }catch(Exception e){throw new RuntimeException(e);}
        });
        export(dest,left,top,size);
    }
    static boolean complete(Path dest,int left,int top,int size)throws IOException{
        for(int x=left>>9;x<=(left+size-1)>>9;x++)for(int z=top>>9;z<=(top+size-1)>>9;z++){
            Path path=dest.resolve("r."+x+"."+z+".png");
            if(!Files.exists(path))return false;
            var img=ImageIO.read(path.toFile());
            for(int i=0;i<512;i+=16)for(int j=0;j<512;j+=16){
                int a=x*512+i-left,b=z*512+j-top;
                if(a<size&&a+16>0&&b<size&&b+16>0&&img.getRGB(i,j)==0)return false;
            }
        }
        return true;
    }
    static void export(Path dest,int left,int top,int size)throws IOException{
        BufferedImage out=new BufferedImage(size,size,BufferedImage.TYPE_INT_RGB);
        var g=out.createGraphics();int missing=0;
        for(int x=left>>9;x<=(left+size-1)>>9;x++)for(int z=top>>9;z<=(top+size-1)>>9;z++){
            var img=ImageIO.read(dest.resolve("r."+x+"."+z+".png").toFile());
            for(int i=0;i<512;i+=16)for(int j=0;j<512;j+=16){
                int a=x*512+i-left,b=z*512+j-top;
                if(a<size&&a+16>0&&b<size&&b+16>0&&img.getRGB(i,j)==0)missing++;
            }
            g.drawImage(img,x*512-left,z*512-top,null);
        }
        g.dispose();System.out.println("Missing chunks: "+missing);
        write(out,dest.resolve(missing==0?"world-map.png":"partial.png"));
    }
}







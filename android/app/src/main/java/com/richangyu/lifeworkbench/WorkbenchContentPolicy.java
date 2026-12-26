package com.richangyu.lifeworkbench;
import java.net.URI;
import java.security.MessageDigest;
final class WorkbenchContentPolicy {
    static final int CHUNK=196608, LIMIT=8*1024*1024;
    private WorkbenchContentPolicy(){}
    static boolean clean(String value){return value!=null&&!value.matches("(?s).*[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f].*");}
    static boolean text(String value,int max,boolean required){return clean(value)&&value.length()<=max&&(!required||!value.replaceAll("[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]","").isEmpty());}
    static boolean id(String value){return value!=null&&value.matches("[A-Za-z0-9_-]{1,100}");}
    static boolean action(String value){return "photo.edit".equals(value)||"receipt.create".equals(value)||"table.create".equals(value)||"table.update".equals(value)||"row.create".equals(value)||"row.update".equals(value)||"row.delete".equals(value)||"row.restore".equals(value)||"photo.create".equals(value);}
    static boolean endpoint(String value){
        if(value==null)return false;
        if(value.matches("/api/mobile-content\\?mode=(photos|tables)&page=(0|[1-9][0-9]{0,2})"))return true;
        if(value.matches("/api/mobile-content\\?mode=photos&page=(0|[1-9][0-9]{0,2})&filter=(favorite|unfiled|[0-9a-f]{64})"))return true;
        if(value.matches("/api/mobile-content\\?mode=rows&table=[A-Za-z0-9_-]{1,100}&page=(0|[1-9][0-9]{0,2})&trash=(0|1)"))return true;
        if(!value.matches("/api/mobile-content-image\\?id=[A-Za-z0-9_-]{1,100}&revision=[0-9a-f]{64}&offset=(0|[1-9][0-9]{0,7})&tag=(first|[0-9a-f]{64})"))return false;
        try{String raw=value.substring(value.indexOf("&offset=")+8,value.indexOf("&tag="));int at=Integer.parseInt(raw);return at<=LIMIT&&at%CHUNK==0&&(at==0||!value.endsWith("=first"));}catch(Exception ignored){return false;}
    }
    static boolean response(int status,String type,String url,String origin,String endpoint){
        if(status!=200||type==null||!type.split(";",2)[0].trim().equalsIgnoreCase("application/json")||(!endpoint(endpoint)&&!"/api/mobile-content-actions".equals(endpoint)))return false;
        try{URI a=new URI(url),b=new URI(origin+endpoint);return "https".equalsIgnoreCase(a.getScheme())&&a.getHost()!=null&&a.getHost().equalsIgnoreCase(b.getHost())&&(a.getPort()==-1||a.getPort()==443)&&a.getRawUserInfo()==null&&a.getRawFragment()==null&&a.getRawPath().equals(b.getRawPath())&&java.util.Objects.equals(a.getRawQuery(),b.getRawQuery());}catch(Exception ignored){return false;}
    }
    static String sha(byte[] bytes){try{StringBuilder result=new StringBuilder();for(byte b:MessageDigest.getInstance("SHA-256").digest(bytes))result.append(String.format(java.util.Locale.US,"%02x",b&255));return result.toString();}catch(Exception ignored){return "";}}
    static boolean receipt(String request,String operation,String expectedOperation,String target,String expectedTarget,String state,boolean probe){
        if(!WorkbenchTaskWritePolicy.requestId(request)||!action(operation)||!operation.equals(expectedOperation))return false;
        boolean created="receipt.create".equals(operation)||"photo.create".equals(operation)||"table.create".equals(operation)||"row.create".equals(operation);
        return (created?target!=null&&target.matches("content-[0-9a-f]{16}-"+request):id(target)&&target.equals(expectedTarget))&&("applied".equals(state)||"cancelled".equals(state)||(probe&&"not-confirmed".equals(state)));
    }
}

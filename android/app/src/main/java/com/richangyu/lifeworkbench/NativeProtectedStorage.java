package com.richangyu.lifeworkbench;

import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;


/** Encrypted app-private JSON. Existing plain JSON stays readable until the user next edits it. */
final class NativeProtectedStorage {
    private NativeProtectedStorage() {}
    private static final String PREFIX="protected-v1:";
    private static final String ALIAS = "richangyu.submissions.v1";
    private static synchronized SecretKey secret(boolean create)throws Exception {
        if(Build.VERSION.SDK_INT<23)throw new IllegalStateException("Android 6+ required");
        KeyStore keys=KeyStore.getInstance("AndroidKeyStore");keys.load(null);
        if(keys.containsAlias(ALIAS))return (SecretKey)keys.getKey(ALIAS,null);
        if(!create)throw new IllegalStateException("Local key unavailable");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }
    static String seal(String purpose, byte[] plain)throws Exception {
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,secret(true));
        cipher.updateAAD(purpose.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+
            Base64.encodeToString(cipher.doFinal(plain),Base64.NO_WRAP);
    }
    static byte[] open(String purpose,String protectedValue)throws Exception {
        String[] parts=protectedValue.split("\\.",-1);
        if(parts.length!=2)throw new IllegalArgumentException("Invalid storage format");
        byte[] iv=Base64.decode(parts[0],Base64.NO_WRAP);
        if(iv.length!=12)throw new IllegalArgumentException("Invalid initialization vector");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,secret(false),new GCMParameterSpec(128,iv));
        cipher.updateAAD(purpose.getBytes(StandardCharsets.UTF_8));
        return cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP));
    }
    static String read(SharedPreferences prefs,String key,String area,String fallback) {
        String raw=prefs.getString(key,null);
        if(raw==null)return fallback;
        if(raw.startsWith("{")||raw.startsWith("["))return raw;
        try{
            if(raw.length()>6000000||!raw.startsWith(PREFIX))throw new IllegalArgumentException();
            return new String(open(area+":"+key,raw.substring(PREFIX.length())),StandardCharsets.UTF_8);
        }catch(Exception e){
            throw new IllegalStateException("本机内容无法解密。已保留原件，请勿卸载或清空应用数据。");
        }
    }
    static boolean write(SharedPreferences prefs,String key,String area,String json){
        try{
            byte[] bytes=json.getBytes(StandardCharsets.UTF_8);
            if(bytes.length>4000000)return false;
            String protectedValue=PREFIX+seal(area+":"+key,bytes);
            return prefs.edit().putString(key,protectedValue).commit();
        }catch(Exception e){return false;}
    }
}

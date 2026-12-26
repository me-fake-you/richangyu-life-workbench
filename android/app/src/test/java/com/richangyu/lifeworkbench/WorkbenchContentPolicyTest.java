package com.richangyu.lifeworkbench;
import org.junit.Test;
import static org.junit.Assert.*;
public class WorkbenchContentPolicyTest {
 private final String request="a1111111-1111-4111-8111-111111111111";
 private final String revision=new String(new char[64]).replace('\0','a');
 @Test public void onlyExactContentEndpointsAreAdmitted(){
  for(String path:new String[]{"/api/mobile-content?mode=photos&page=0","/api/mobile-content?mode=tables&page=2","/api/mobile-content?mode=rows&table=x&page=0&trash=1"})
   {assertTrue(WorkbenchContentPolicy.endpoint(path));assertTrue(WorkbenchClientPolicy.allowsEndpoint(path,false));assertFalse(WorkbenchClientPolicy.allowsEndpoint(path,true));}
  assertTrue(WorkbenchClientPolicy.allowsEndpoint("/api/mobile-content-actions",true));assertFalse(WorkbenchClientPolicy.allowsEndpoint("/api/mobile-content-actions",false));
  for(String path:new String[]{"/api/mobile-content?mode=photos&page=0&owner=x","/api/mobile-content/?mode=photos&page=0","/api/mobile-content?mode=tables&page=00","/api/mobile-content?mode=rows&table=../x&page=0&trash=0"})
   assertFalse(WorkbenchContentPolicy.endpoint(path));
 }
 @Test public void onlyOpaqueAlbumFiltersOnPhotoReads(){
  String base="/api/mobile-content?mode=photos&page=0&filter=";
  for(String filter:new String[]{"favorite","unfiled",revision}){
   assertTrue(WorkbenchClientPolicy.allowsEndpoint(base+filter,false));
   assertFalse(WorkbenchClientPolicy.allowsEndpoint(base+filter,true));
  }
  for(String filter:new String[]{"","album","me","favorite&owner=x",revision+"a"})assertFalse(WorkbenchContentPolicy.endpoint(base+filter));
  assertFalse(WorkbenchContentPolicy.endpoint(base.replace("photos","tables")+revision));
 }
 @Test public void imageOffsetsAreBoundedAlignedAndVersionPinned(){
  String start="/api/mobile-content-image?id=x&revision="+revision+"&offset=";
  assertTrue(WorkbenchContentPolicy.endpoint(start+"0&tag=first"));
  assertTrue(WorkbenchContentPolicy.endpoint(start+"196608&tag="+revision));
  assertFalse(WorkbenchContentPolicy.endpoint(start+"1&tag="+revision));
  assertFalse(WorkbenchContentPolicy.endpoint(start+"196608&tag=first"));
  assertFalse(WorkbenchContentPolicy.endpoint(start+"99999999&tag="+revision));
 }
 @Test public void receiptBindsOperationIdAndState(){
  String id="content-abcdef0123456789-"+request;
  assertTrue(WorkbenchContentPolicy.receipt(request,"photo.create","photo.create",id,"","applied",false));
  assertTrue(WorkbenchContentPolicy.receipt(request,"row.delete","row.delete","row","row","cancelled",false));
  assertFalse(WorkbenchContentPolicy.receipt(request,"row.delete","row.update","row","row","applied",false));
  assertFalse(WorkbenchContentPolicy.receipt(request,"row.update","row.update","wrong","row","applied",false));
  assertFalse(WorkbenchContentPolicy.receipt(request,"photo.create","photo.create",id,"","not-confirmed",false));
  assertTrue(WorkbenchContentPolicy.receipt(request,"photo.create","photo.create",id,"","not-confirmed",true));
 }
 @Test public void bodyResponseRequiresExactOriginAndQuery(){
  String origin="https://example.com",path="/api/mobile-content?mode=photos&page=0";
  assertTrue(WorkbenchContentPolicy.response(200,"application/json; charset=utf-8",origin+path,origin,path));
  assertFalse(WorkbenchContentPolicy.response(200,"application/json","https://other.com"+path,origin,path));
  assertFalse(WorkbenchContentPolicy.response(200,"application/json",origin+path+"#x",origin,path));
  assertFalse(WorkbenchContentPolicy.response(200,"application/jsonx",origin+path,origin,path));
 }
 @Test public void invalidTextCannotCreateAnUnrecoverableLocalSubmission(){
  assertFalse(WorkbenchContentPolicy.text("\ufeff",100,true));
  assertFalse(WorkbenchContentPolicy.text("\u0000",100,false));
  assertTrue(WorkbenchContentPolicy.text("fixture\nnote",500,false));
  assertEquals(64,WorkbenchContentPolicy.sha(new byte[]{1,2,3}).length());
 }
}

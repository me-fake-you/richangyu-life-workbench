package com.richangyu.lifeworkbench;
import org.junit.Test;
import java.util.List;
import static org.junit.Assert.*;
public class NativeFeatureCatalogTest {
 @Test public void nativeNutritionWorkAndDraftsAreDiscoverable() {
  for(String query:new String[]{"\u70ed\u91cf","\u517c\u804c \u5de5\u65f6","\u672c\u673a \u8349\u7a3f","\u5e94\u6536 \u7ed3\u7b97"}) {
   List<NativeFeatureCatalog.Entry> matches=NativeFeatureCatalog.search(query,NativeFeatureCatalog.Scope.NATIVE);
   assertFalse(query,matches.isEmpty());for(NativeFeatureCatalog.Entry entry:matches)assertTrue(entry.nativeInApp);
  }
 }
 @Test public void tasksAndGoalOverviewAreDiscoverable() {
  assertFalse(NativeFeatureCatalog.search("任务",NativeFeatureCatalog.Scope.NATIVE).isEmpty());
  assertFalse(NativeFeatureCatalog.search("目标管理",NativeFeatureCatalog.Scope.NATIVE).isEmpty());
 }
 @Test public void webOnlyFeaturesAreLabelledHonestly() {
  List<NativeFeatureCatalog.Entry> matches=NativeFeatureCatalog.search("\u79c1\u5bc6",NativeFeatureCatalog.Scope.WEB);
  assertFalse(matches.isEmpty());for(NativeFeatureCatalog.Entry entry:matches)assertFalse(entry.nativeInApp);
  assertFalse(NativeFeatureCatalog.search("\u76f8\u518c",NativeFeatureCatalog.Scope.NATIVE).isEmpty());
  assertFalse(NativeFeatureCatalog.search("\u8868\u683c",NativeFeatureCatalog.Scope.NATIVE).isEmpty());
 }
 @Test public void searchRequiresEveryTermAndDoesNotMutateTheCatalog() {
  assertTrue(NativeFeatureCatalog.search("\u70ed\u91cf \u4e0d\u5b58\u5728",NativeFeatureCatalog.Scope.ALL).isEmpty());
  int size=NativeFeatureCatalog.search("",NativeFeatureCatalog.Scope.ALL).size();
  assertEquals(size,NativeFeatureCatalog.search(null,NativeFeatureCatalog.Scope.ALL).size());
 }
 @Test public void everyEntryAppearsExactlyOnceAndIsSearchable() {
  List<NativeFeatureCatalog.Entry> entries=NativeFeatureCatalog.search("",NativeFeatureCatalog.Scope.ALL);
  java.util.Set<String> keys=new java.util.HashSet<>();
  for(int i=0;i<NativeFeatureCatalog.SECTIONS.length;i++){
   for(NativeFeatureCatalog.Entry e:NativeFeatureCatalog.group(i,entries)){
    assertTrue(keys.add(e.key));assertTrue(NativeFeatureCatalog.search(e.title,NativeFeatureCatalog.Scope.ALL).contains(e));
   }
  }
  assertEquals(entries.size(),keys.size());
 }
 @Test public void shortcutsStayLocalNativeUniqueAndBounded(){
  assertEquals(6,NativeFeatureCatalog.shortcuts(null).size());
  assertEquals(6,NativeFeatureCatalog.shortcuts("x,unknown,advancedWeb").size());
  assertEquals(1,NativeFeatureCatalog.shortcuts("vault,vault,advancedWeb").size());
  assertEquals("tasks",NativeFeatureCatalog.shortcuts("tasks,records").get(0).key);
  assertEquals(6,NativeFeatureCatalog.shortcuts("tasks,records,schedule,checkin,photos,history,backup").size());
  assertEquals(1,NativeFeatureCatalog.columns(320,1.9f,6));
  assertEquals(2,NativeFeatureCatalog.columns(360,1.35f,6));
  assertEquals(3,NativeFeatureCatalog.columns(412,1f,6));
  assertEquals(6,NativeFeatureCatalog.columns(800,1f,6));
 }
}

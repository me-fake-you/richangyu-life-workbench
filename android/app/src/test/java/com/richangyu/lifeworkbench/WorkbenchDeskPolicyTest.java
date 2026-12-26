package com.richangyu.lifeworkbench;
import org.junit.Test;
import static org.junit.Assert.*;

public class WorkbenchDeskPolicyTest {
    @Test public void endpointIsBoundToOriginAndResponseType(){
        String base="https://unit.example.org", path=WorkbenchDeskPolicy.ENDPOINT;
        assertTrue(WorkbenchClientPolicy.allowsEndpoint(path,true));
        assertFalse(WorkbenchClientPolicy.allowsEndpoint(path,false));
        assertFalse(WorkbenchClientPolicy.allowsEndpoint(path+"?actor=other",true));
        assertTrue(WorkbenchDeskPolicy.response(base+path,base,"application/json; charset=utf-8"));
        assertFalse(WorkbenchDeskPolicy.response("https://other.example.org"+path,base,"application/json"));
        assertFalse(WorkbenchDeskPolicy.response(base+path,base,"text/html"));
    }
    @Test public void confirmationChecksIdOperationAndOutcome(){
        String id="f9123456-1111-4567-8999-000000000000";
        assertTrue(WorkbenchDeskPolicy.receipt(id,id,"news.add","news.add","row","applied","save"));
        assertFalse(WorkbenchDeskPolicy.receipt(id,id,"news.add","job.edit","row","applied","save"));
        assertFalse(WorkbenchDeskPolicy.receipt(id,id,"news.add","news.add","row","not-confirmed","save"));
        assertFalse(WorkbenchDeskPolicy.receipt(id,"wrong","news.add","news.add","row","applied","save"));
    }
    @Test public void datesAndCentsHaveExplicitLimits(){
        assertTrue(WorkbenchDeskPolicy.validDate("2024-02-29"));
        assertFalse(WorkbenchDeskPolicy.validDate("2025-02-29"));
        assertEquals(1001,WorkbenchDeskPolicy.cents("10.01"));
        assertEquals(-1,WorkbenchDeskPolicy.cents("1.001"));
        assertEquals(-1,WorkbenchDeskPolicy.cents("-1"));
    }
}

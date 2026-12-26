package com.richangyu.lifeworkbench;

import org.junit.Test;
import static org.junit.Assert.*;

public class WorkbenchConnectionPolicyTest {
    private final WorkbenchConnectionPolicy policy = new WorkbenchConnectionPolicy();

    @Test public void metadataMayOnlyAllowOneVerifiedDocument() {
        for (int status : new int[]{-1,0,100,204,302,401,403,404,429,503,600}) {
            policy.start();
            assertFalse(policy.checkedLanding(status));
            assertFalse(policy.checkedLanding(200));
        }
        policy.start();
        assertTrue(policy.checkedLanding(200));
        assertFalse(policy.checkedLanding(200));
    }
    @Test public void failedDocumentCannotBeRecoveredByStaleMetadata() {
        policy.fail(true);
        assertFalse(policy.checkedLanding(200));
        assertEquals(WorkbenchConnectionPolicy.Stage.CERTIFICATE,policy.stage());
        policy.start();
        policy.response(403);
        assertFalse(policy.checkedLanding(200));
        assertEquals(WorkbenchConnectionPolicy.Stage.LIMITED,policy.stage());
    }
    @Test public void intendedLandingReadsAtMostOnce() {
        assertTrue(policy.finish(true));
        assertFalse(policy.finish(true));
        assertEquals(WorkbenchConnectionPolicy.Stage.READING, policy.stage());
    }
    @Test public void loginPageStaysVisibleAndCannotStartReads() {
        policy.response(401);
        assertFalse(policy.finish(true));
        assertFalse(policy.stage().problem);
        assertEquals(WorkbenchConnectionPolicy.Stage.SIGN_IN, policy.stage());
    }
    @Test public void externalDocumentCannotStartARead() {
        assertFalse(policy.finish(false));
        assertFalse(policy.finish(true));
        policy.start();
        assertTrue(policy.finish(true));
    }
    @Test public void verificationPageHasHelpWithoutHidingTheProvider() {
        policy.response(403);
        assertFalse(policy.stage().problem);
        assertEquals(WorkbenchConnectionPolicy.Stage.LIMITED, policy.stage());
        assertFalse(policy.finish(true));
        policy.start();
        assertTrue(policy.finish(true));
    }
    @Test public void noErrorPageCanStartARead() {
        for (int status=400; status<=599; status++) {
            policy.start();
            policy.response(status);
            assertFalse(policy.finish(true));
            assertFalse(policy.stage().guidance().isEmpty());
        }
    }
    @Test public void certificatesAreNeverDowngradedByLateCallbacks() {
        policy.fail(true);
        policy.fail(false);
        policy.response(403);
        policy.readFailed();
        assertFalse(policy.finish(true));
        assertEquals(WorkbenchConnectionPolicy.Stage.CERTIFICATE, policy.stage());
        assertTrue(policy.stage().problem);
    }
    @Test public void reloadReleasesOnlyPreviousFailure() {
        policy.fail(false);
        assertFalse(policy.finish(true));
        policy.start();
        assertTrue(policy.finish(true));
        policy.readFailed();
        assertTrue(policy.stage().problem);
        assertFalse(policy.finish(true));
    }
    @Test public void interactionRequiredAfterLoginExpires() {
        assertTrue(policy.finish(true));
        policy.loginRequired();
        assertFalse(policy.stage().problem);
        assertFalse(policy.finish(true));
    }
    @Test public void missingPagesThrottlingAndOutagesHaveDifferentHints() {
        policy.response(404);
        assertEquals(WorkbenchConnectionPolicy.Stage.ADDRESS,policy.stage());
        policy.start();
        policy.response(429);
        assertEquals(WorkbenchConnectionPolicy.Stage.WAIT,policy.stage());
        policy.start();
        policy.response(503);
        assertEquals(WorkbenchConnectionPolicy.Stage.SERVICE,policy.stage());
    }
    @Test public void onlyFixedStageNamesReachDiagnosticReports() {
        for (WorkbenchConnectionPolicy.Stage stage : WorkbenchConnectionPolicy.Stage.values()) {
            String report=WorkbenchDiagnosticReport.connection("1.8.26-preview",35,stage.report,
                true,false,false,false,false,false,0);
            assertTrue(report.contains("connectionState: "+stage.report+"\n"));
            assertFalse(report.contains("https://"));
        }
    }
}

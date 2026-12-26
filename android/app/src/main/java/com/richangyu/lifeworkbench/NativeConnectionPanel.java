package com.richangyu.lifeworkbench;

import android.app.Activity;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Keeps the provider's login controls usable with a keyboard or a large font. */
final class NativeConnectionPanel extends LinearLayout {
    final WorkbenchConnectionPolicy state = new WorkbenchConnectionPolicy();
    private final WebView browser;
    private final TextView status;
    private final TextView heading;
    private final TextView explanation;
    private final ScrollView problem;
    private final Button webCheck;
    private final Button retry;
    private final Runnable slow = () -> showSlowMessage();

    NativeConnectionPanel(Activity host, WebView web, Runnable close, Runnable reload,
            Runnable help, Runnable address, Runnable openWeb) {
        super(host);
        browser = web;
        setOrientation(VERTICAL);
        setBackgroundColor(Color.WHITE);
        LinearLayout header = NativeUi.column(host);
        header.setBackgroundColor(NativeUi.PAPER);
        header.setPadding(dp(12),dp(8),dp(12),dp(6));
        LinearLayout actions = new LinearLayout(host);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        addAction(actions, "返回 App", close);
        retry = addAction(actions, "重新加载", reload);
        addAction(actions, "帮助", help);
        header.addView(actions, new LayoutParams(-1,-2));
        status = NativeUi.label(host, "", 13, NativeUi.FOREST, true);
        status.setPadding(dp(6),dp(7),dp(6),dp(3));
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        header.addView(status, new LayoutParams(-1,-2));
        addView(header,new LayoutParams(-1,-2));

        FrameLayout body = new FrameLayout(host);
        addView(body,new LayoutParams(-1,0,1));
        body.addView(browser, new FrameLayout.LayoutParams(-1,-1));
        problem = new ScrollView(host);
        problem.setBackgroundColor(NativeUi.PAPER);
        problem.setFillViewport(true);
        LinearLayout box = NativeUi.column(host);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(dp(22), dp(14), dp(22), dp(26));
        box.addView(new NativeUi.IconView(host,"leaf",NativeUi.FOREST),new LayoutParams(dp(44),dp(44)));
        heading = NativeUi.label(host,"",22,NativeUi.INK,true);
        heading.setPadding(0,dp(14),0,dp(8));
        heading.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        box.addView(heading);
        explanation = NativeUi.label(host,"",15,NativeUi.MUTED,false);
        explanation.setPadding(0,0,0,dp(18));
        box.addView(explanation);
        Button edit = NativeUi.button(host,"核对工作台地址",true);
        edit.setOnClickListener(v -> address.run());
        box.addView(edit);
        webCheck = NativeUi.button(host,"在浏览器查看工作台",false);
        webCheck.setOnClickListener(v -> openWeb.run());
        box.addView(webCheck);
        problem.addView(box);
        body.addView(problem,new FrameLayout.LayoutParams(-1,-1));
        render();
    }

    private int dp(int value) { return NativeUi.dp(getContext(), value); }

    private Button addAction(LinearLayout row, String text, Runnable listener) {
        Button button = NativeUi.button(getContext(),text,false);
        button.setTextSize(13);
        button.setMinHeight(dp(48));
        button.setMinimumHeight(dp(48));
        button.setPadding(dp(3),dp(6),dp(3),dp(6));
        button.setOnClickListener(v -> listener.run());
        LayoutParams spec = new LayoutParams(0,-2,1);
        spec.setMargins(dp(2),0,dp(2),0);
        row.addView(button,spec);
        return button;
    }

    private void showSlowMessage() {
        if (state.stage() == WorkbenchConnectionPolicy.Stage.LOADING) {
            status.setText("连接时间较长，请检查网络或点“帮助”。");
        }
    }

    void render() {
        removeCallbacks(slow);
        WorkbenchConnectionPolicy.Stage stage = state.stage();
        retry.setEnabled(stage != WorkbenchConnectionPolicy.Stage.READING);
        status.setVisibility(stage.problem ? GONE : VISIBLE);
        status.setText(stage.label);
        status.setTextColor(stage == WorkbenchConnectionPolicy.Stage.LIMITED ? 0xFF8B433F : NativeUi.FOREST);
        if (stage == WorkbenchConnectionPolicy.Stage.LOADING) postDelayed(slow, 12000);
        browser.setVisibility(stage.problem ? INVISIBLE : VISIBLE);
        problem.setVisibility(stage.problem ? VISIBLE : GONE);
        if (stage.problem) {
            heading.setText(stage.label);
            explanation.setText(stage.guidance());
            webCheck.setVisibility(stage == WorkbenchConnectionPolicy.Stage.CERTIFICATE ? GONE : VISIBLE);
            problem.scrollTo(0,0);
        }
    }

    @Override protected void onDetachedFromWindow() {
        removeCallbacks(slow);
        super.onDetachedFromWindow();
    }
}

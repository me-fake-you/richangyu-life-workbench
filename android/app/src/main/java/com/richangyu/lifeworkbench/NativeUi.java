package com.richangyu.lifeworkbench;

import android.animation.ValueAnimator;
import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.StateListAnimator;
import android.app.AlertDialog;
import android.provider.Settings;
import android.view.ViewAnimationUtils;
import android.widget.NumberPicker;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Shared native surfaces, typography, and vector drawing; no web content or network dependencies. */
final class NativeUi {
    static final int INK = 0xFF203D34;
    static final int MUTED = 0xFF566D63;
    static final int FOREST = 0xFF1D5043;
    static final int PAPER = 0xFFF6F8F5;
    static final int MINT = 0xFFE5EFE7;
    static final int AMBER = 0xFFE5AE6F;
    static final int BLUE = 0xFF627F98;
    static final int ROSE = 0xFFAC716B;
    static final int BORDER = 0xFFE3E7DD;
    static final Typeface BODY = Typeface.create("sans-serif", Typeface.NORMAL);
    static final Typeface MEDIUM = Typeface.create("sans-serif-medium", Typeface.NORMAL);
    static final Typeface DISPLAY = Typeface.create("serif", Typeface.BOLD);

    private NativeUi() { }
    static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }
    static int alpha(int color, int amount) {
        return (color & 0x00FFFFFF) | (amount << 24);
    }
    static GradientDrawable shape(Context context, int color, int radius, int border) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(context, radius));
        if (border != Color.TRANSPARENT) shape.setStroke(dp(context, 1), border);
        return shape;
    }
    static GradientDrawable shape(Context context, int color, int radius) {
        return shape(context, color, radius, Color.TRANSPARENT);
    }
    static GradientDrawable pageBackground() {
        return new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[] { PAPER, 0xFFF2F6F1, 0xFFF8F8F4 });
    }
    static GradientDrawable focusBackground(Context context) {
        GradientDrawable shape = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[] { 0xFF294F3F, 0xFF193A2E });
        shape.setCornerRadius(dp(context, 24));
        return shape;
    }
    static Drawable touch(Context context, int color, int radius, int border) {
        return new RippleDrawable(ColorStateList.valueOf(alpha(FOREST, 28)),
            shape(context, color, radius, border), shape(context, Color.WHITE, radius));
    }
    static LinearLayout column(Context context) {
        LinearLayout view = new LinearLayout(context);
        view.setOrientation(LinearLayout.VERTICAL);
        return view;
    }
    static TextView label(Context context, String value, int size, int color, boolean bold) {
        TextView view = new TextView(context);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setTypeface(bold ? MEDIUM : BODY);
        view.setLineSpacing(0, 1.2f);
        return view;
    }
    static TextView badge(Context context, String value, int fill, int ink) {
        TextView view = label(context, value, 12, ink, true);
        view.setPadding(dp(context, 10), dp(context, 5), dp(context, 10), dp(context, 5));
        view.setBackground(shape(context, fill, 10));
        view.setGravity(Gravity.CENTER);
        return view;
    }
    static Button button(Context context, String value, boolean primary) {
        Button button = new Button(context);
        button.setText(value);
        button.setAllCaps(false);
        button.setTextSize(15);
        button.setTypeface(MEDIUM);
        button.setMinHeight(dp(context, 52));
        button.setMinimumHeight(dp(context, 52));
        button.setMinWidth(0);
        button.setPadding(dp(context, 16), dp(context, 12), dp(context, 16), dp(context, 12));
        if (motionAllowed(context)) {
            StateListAnimator states = new StateListAnimator();
            ObjectAnimator pressed = ObjectAnimator.ofPropertyValuesHolder(button,
                PropertyValuesHolder.ofFloat("scaleX", .98f), PropertyValuesHolder.ofFloat("scaleY", .98f));
            pressed.setDuration(90);
            ObjectAnimator rest = ObjectAnimator.ofPropertyValuesHolder(button,
                PropertyValuesHolder.ofFloat("scaleX", 1f), PropertyValuesHolder.ofFloat("scaleY", 1f));
            rest.setDuration(140);
            states.addState(new int[] {android.R.attr.state_pressed, android.R.attr.state_enabled}, pressed);
            states.addState(new int[] {}, rest); button.setStateListAnimator(states);
        } else button.setStateListAnimator(null);
        button.setElevation(0);
        decorateButton(button, primary ? FOREST : Color.WHITE,
            primary ? Color.WHITE : INK, primary ? Color.TRANSPARENT : BORDER);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(0, dp(context, 6), 0, dp(context, 6));
        button.setLayoutParams(params);
        return button;
    }
    static void decorateButton(Button button, int fill, int ink, int border) {
        Context context = button.getContext();
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] {-android.R.attr.state_enabled},
            shape(context, 0xFFE4E8E1, 16, BORDER));
        states.addState(new int[] {}, touch(context, fill, 16, border));
        button.setBackgroundTintList(null);
        button.setBackground(states);
        button.setTextColor(new ColorStateList(
            new int[][] { {-android.R.attr.state_enabled}, {} },
            new int[] { MUTED, ink }));
    }
    static void styleInput(EditText input) {
        Context context = input.getContext();
        input.setTextSize(16);
        input.setTextColor(INK);
        input.setHintTextColor(MUTED);
        input.setTypeface(BODY);
        input.setPadding(dp(context, 14), dp(context, 14), dp(context, 14), dp(context, 14));
        input.setMinHeight(dp(context, 52));
        input.setBackgroundTintList(null);
        input.setBackground(shape(context, PAPER, 14, BORDER));
    }
    static LinearLayout stat(Context context, int count, String title, Runnable action) {
        LinearLayout box = column(context);
        box.setPadding(dp(context, 8), dp(context, 6), dp(context, 8), dp(context, 6));
        TextView number = label(context, Integer.toString(count), 29, FOREST, false);
        number.setTypeface(DISPLAY);
        box.addView(number);
        TextView caption = label(context, title, 12, MUTED, false);
        caption.setPadding(0, dp(context, 4), 0, 0);
        box.addView(caption);
        if (action != null) {
            box.setBackground(touch(context, Color.WHITE, 12, Color.TRANSPARENT));
            box.setOnClickListener(v -> action.run());
            box.setMinimumHeight(dp(context, 72));
        }
        return box;
    }
    static LinearLayout navItem(Context context, String title, String key,
                                 boolean active, View.OnClickListener listener) {
        LinearLayout item = column(context);
        item.setGravity(Gravity.CENTER);
        item.setPadding(dp(context, 2), dp(context, 7), dp(context, 2), dp(context, 7));
        item.setMinimumHeight(dp(context, 70));
        item.setTag(key);
        FrameLayout iconSlot = new FrameLayout(context);
        IconView icon = new IconView(context, key, MUTED);
        iconSlot.addView(icon, new FrameLayout.LayoutParams(dp(context, 23), dp(context, 23), Gravity.CENTER));
        item.addView(iconSlot, new LinearLayout.LayoutParams(dp(context, 42), dp(context, 32)));
        TextView caption = label(context, title, 12, MUTED, false);
        caption.setGravity(Gravity.CENTER);
        caption.setPadding(0, dp(context, 3), 0, 0);
        item.addView(caption);
        item.setOnClickListener(listener);
        item.setBackground(touch(context, Color.WHITE, 16, Color.TRANSPARENT));
        item.setContentDescription(title);
        item.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        caption.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        selectNav(item, active);
        return item;
    }
    static void selectNav(View view, boolean active) {
        LinearLayout item = (LinearLayout) view;
        FrameLayout iconSlot = (FrameLayout) item.getChildAt(0);
        IconView icon = (IconView) iconSlot.getChildAt(0);
        TextView caption = (TextView) item.getChildAt(1);
        item.setSelected(active);
        iconSlot.setBackground(shape(view.getContext(), active ? MINT : Color.TRANSPARENT, 12));
        icon.setInk(active ? FOREST : MUTED);
        caption.setTextColor(active ? FOREST : MUTED);
        caption.setTypeface(active ? MEDIUM : BODY);
        item.setContentDescription(caption.getText() + (active ? "\uff0c\u5df2\u9009\u4e2d" : ""));
    }
    static LinearLayout message(Context context, String value, boolean mine) {
        LinearLayout bubble = column(context);
        bubble.setPadding(dp(context, 15), dp(context, 12), dp(context, 15), dp(context, 12));
        bubble.setBackground(shape(context, mine ? MINT : Color.WHITE, 18, mine ? Color.TRANSPARENT : BORDER));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(mine ? dp(context, 24) : 0, dp(context, 6),
            mine ? 0 : dp(context, 16), dp(context, 6));
        bubble.setLayoutParams(params);
        TextView role = label(context, mine ? "\u4f60" : "AI \u751f\u6d3b\u52a9\u624b", 12, FOREST, true);
        bubble.addView(role);
        TextView body = label(context, value, 15, INK, false);
        body.setPadding(0, dp(context, 6), 0, 0);
        body.setTextIsSelectable(true);
        body.setLineSpacing(dp(context, 2), 1.2f);
        bubble.addView(body);
        return bubble;
    }
    static void enter(View view) {
        if (!motionAllowed(view.getContext())) return;
        view.setAlpha(0);
        view.setTranslationY(dp(view.getContext(), 9));
        view.animate().alpha(1).translationY(0).setDuration(220).start();
    }

    static boolean motionAllowed(Context context) {
        try {
            return Build.VERSION.SDK_INT >= 26 ? ValueAnimator.areAnimatorsEnabled() :
                Settings.Global.getFloat(context.getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f;
        } catch (RuntimeException ignored) { return false; }
    }
    static void reveal(View view) {
        if (!motionAllowed(view.getContext())) return;
        view.post(() -> {
            if (!view.isAttachedToWindow() || view.getWidth() == 0 || view.getHeight() == 0) return;
            ViewAnimationUtils.createCircularReveal(view, view.getWidth() / 2, 0, 0,
                (float) Math.hypot(view.getWidth(), view.getHeight())).setDuration(230).start();
        });
    }
    interface DurationChoice { void selected(int minutes); }
    static void durationPicker(Context context, int initial, DurationChoice callback) {
        int[] values = {5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 90, 120};
        String[] labels = new String[values.length]; int selected = 4;
        for (int i = 0; i < values.length; i++) { labels[i] = values[i] + " 分钟"; if (values[i] == initial) selected = i; }
        NumberPicker picker = new NumberPicker(context);
        picker.setMinValue(0); picker.setMaxValue(values.length - 1); picker.setDisplayedValues(labels);
        picker.setWrapSelectorWheel(false); picker.setValue(selected); picker.setContentDescription("选择日程时长");
        new AlertDialog.Builder(context).setTitle("快捷选择时长").setView(picker).setNegativeButton("返回", null)
            .setPositiveButton("使用此时长", (dialog, which) -> {
                picker.clearFocus(); callback.selected(values[picker.getValue()]);
            }).show();
    }
    static void confirmed(FrameLayout root, String message) {
        View previous = root.findViewWithTag("confirmed-save-feedback");
        if (previous != null) root.removeView(previous);
        LinearLayout notice = column(root.getContext()); notice.setOrientation(LinearLayout.HORIZONTAL);
        notice.setTag("confirmed-save-feedback"); notice.setGravity(Gravity.CENTER_VERTICAL);
        notice.setPadding(dp(root.getContext(), 16), dp(root.getContext(), 12), dp(root.getContext(), 16), dp(root.getContext(), 12));
        notice.setBackground(shape(root.getContext(), MINT, 16, BORDER));
        notice.addView(new IconView(root.getContext(), "check", FOREST), new LinearLayout.LayoutParams(dp(root.getContext(), 26), dp(root.getContext(), 26)));
        TextView label = label(root.getContext(), message, 14, FOREST, true);
        label.setPadding(dp(root.getContext(), 10), 0, 0, 0); notice.addView(label, new LinearLayout.LayoutParams(0, -2, 1));
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(-1, -2, Gravity.TOP);
        params.setMargins(dp(root.getContext(), 18), dp(root.getContext(), 80), dp(root.getContext(), 18), 0);
        root.addView(notice, params); notice.announceForAccessibility(message); enter(notice);
        notice.postDelayed(() -> root.removeView(notice), 2200);
    }
    static final class IconView extends View {
        private final String kind;
        private int ink;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        public IconView(Context context, android.util.AttributeSet attrs) {
            super(context, attrs);kind="leaf";ink=FOREST;
            setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        IconView(Context context, String kind, int ink) {
            super(context);
            this.kind = kind; this.ink = ink;
            setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        void setInk(int value) { ink = value; invalidate(); }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int checkpoint = canvas.save();
            float size = Math.min(getWidth(), getHeight());
            canvas.translate((getWidth() - size) / 2f, (getHeight() - size) / 2f);
            canvas.scale(size / 24f, size / 24f);
            paint.setColor(ink); paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1.7f); paint.setStrokeCap(Paint.Cap.ROUND); paint.setStrokeJoin(Paint.Join.ROUND);
            path.reset();
            switch (kind) {
                case "grid":
                    for (int x=3;x<20;x+=10) for (int y=3;y<20;y+=10)
                        canvas.drawRoundRect(x,y,x+7,y+7,1.8f,1.8f,paint); break;
                case "briefcase":
                    canvas.drawRoundRect(2,7,22,20,2,2,paint);
                    path.moveTo(8,7);path.lineTo(8,4);path.lineTo(16,4);path.lineTo(16,7);
                    path.moveTo(2,11);path.quadTo(12,16,22,11); canvas.drawPath(path,paint);
                    canvas.drawLine(12,12,12,15,paint);break;
                case "timer":
                    canvas.drawCircle(12,14,8,paint);canvas.drawLine(12,9,12,14,paint);
                    canvas.drawLine(12,14,15,15,paint);canvas.drawLine(9,2,15,2,paint);
                    canvas.drawLine(12,2,12,5,paint);canvas.drawLine(18,7,20,5,paint);break;
                case "tasks":
                    canvas.drawRoundRect(4,4,20,21,3,3,paint);
                    path.moveTo(8,12);path.lineTo(11,15);path.lineTo(16,9);canvas.drawPath(path,paint);
                    canvas.drawLine(9,3,15,3,paint);break;
                case "edit":
                    path.moveTo(4,20);path.lineTo(5,15);path.lineTo(17,3);path.lineTo(21,7);
                    path.lineTo(9,19);path.close();canvas.drawPath(path,paint);
                    canvas.drawLine(14,6,18,10,paint);canvas.drawLine(13,20,21,20,paint);break;
                case "wallet":
                    canvas.drawRoundRect(3,7,21,20,2.5f,2.5f,paint);
                    path.moveTo(3,10); path.lineTo(3,6);path.lineTo(16,3);path.lineTo(16,7);
                    canvas.drawPath(path,paint);canvas.drawRoundRect(14,11,21,16,1.8f,1.8f,paint);break;
                case "coins":
                    canvas.drawOval(3,4,16,10,paint);
                    path.moveTo(3,7);path.lineTo(3,16);path.quadTo(4,20,9,19);
                    path.moveTo(3,12);path.quadTo(4,15,8,15);canvas.drawPath(path,paint);
                    canvas.drawCircle(16,16,5,paint);canvas.drawLine(16,14.5f,16,17.5f,paint);break;
                case "photo":
                    canvas.drawRoundRect(3,4,21,20,3,3,paint);canvas.drawCircle(8,9,1.5f,paint);
                    path.moveTo(4,18);path.lineTo(9,13);path.lineTo(12,16);path.lineTo(17,10);path.lineTo(21,14);
                    canvas.drawPath(path,paint);break;
                case "table":
                    canvas.drawRoundRect(3,4,21,20,2,2,paint);canvas.drawLine(3,9,21,9,paint);
                    canvas.drawLine(3,14,21,14,paint);canvas.drawLine(10,9,10,20,paint);break;
                case "branch":
                    canvas.drawCircle(6,6,2.4f,paint);canvas.drawCircle(18,10,2.4f,paint);
                    canvas.drawCircle(18,19,2.4f,paint);path.moveTo(6,9);path.lineTo(6,16);
                    path.quadTo(6,19,9,19);path.lineTo(15,19);path.moveTo(6,10);path.lineTo(15,10);
                    canvas.drawPath(path,paint);break;
                case "receipt":
                    path.moveTo(5,21);path.lineTo(5,3);path.lineTo(19,3);path.lineTo(19,21);
                    path.lineTo(15,18);path.lineTo(12,21);path.lineTo(9,18);path.close();
                    canvas.drawPath(path,paint);canvas.drawLine(9,8,15,8,paint);canvas.drawLine(9,12,14,12,paint);break;
                case "book":
                    path.moveTo(12,6);path.quadTo(6,3,2,5);path.lineTo(2,19);path.quadTo(6,17,12,20);
                    path.quadTo(18,17,22,19);path.lineTo(22,5);path.quadTo(17,3,12,6);path.lineTo(12,20);
                    canvas.drawPath(path,paint);break;
                case "news":
                    canvas.drawRoundRect(3,4,18,20,2,2,paint);path.moveTo(16,20);path.lineTo(20,20);
                    path.quadTo(22,20,22,18);path.lineTo(22,8);canvas.drawPath(path,paint);
                    canvas.drawRect(6,8,10,12,paint);canvas.drawLine(13,8,15,8,paint);
                    canvas.drawLine(13,12,15,12,paint);canvas.drawLine(6,16,14,16,paint);break;
                case "chart":
                    canvas.drawLine(3,21,21,21,paint);canvas.drawLine(6,10,6,17,paint);
                    canvas.drawLine(12,4,12,17,paint);canvas.drawLine(18,7,18,17,paint);break;
                case "goal":
                    canvas.drawCircle(11,13,9,paint);canvas.drawCircle(11,13,4.5f,paint);
                    canvas.drawLine(11,13,21,3,paint);canvas.drawLine(18,3,18,6,paint);canvas.drawLine(18,6,21,6,paint);break;
                case "backup":
                    canvas.drawRoundRect(3,4,21,10,2,2,paint);canvas.drawRoundRect(3,14,21,20,2,2,paint);
                    canvas.drawLine(7,7,8,7,paint);canvas.drawLine(7,17,8,17,paint);break;
                case "lock":
                    canvas.drawRoundRect(4,10,20,21,2.5f,2.5f,paint);
                    path.moveTo(7,10);path.lineTo(7,7);path.cubicTo(7,1,17,1,17,7);path.lineTo(17,10);
                    canvas.drawPath(path,paint);canvas.drawLine(12,14,12,17,paint);break;
                case "settings":
                    canvas.drawCircle(12,12,7.5f,paint);canvas.drawCircle(12,12,2.5f,paint);
                    for(int i=0;i<8;i++){canvas.drawLine(12,2,12,4,paint);canvas.rotate(45,12,12);}break;
                case "nutrition":
                    path.moveTo(12, 2); path.cubicTo(17, 7, 19, 10, 19, 14);
                    path.cubicTo(19, 19, 16, 22, 12, 22);
                    path.cubicTo(8, 22, 5, 19, 5, 14);
                    path.cubicTo(5, 11, 7, 8, 9, 7);
                    path.lineTo(9, 13); path.cubicTo(13, 10, 13, 6, 12, 2);
                    canvas.drawPath(path, paint); break;
                case "home":
                    path.moveTo(3, 10); path.lineTo(12, 3); path.lineTo(21, 10);
                    canvas.drawPath(path, paint);
                    canvas.drawRoundRect(6, 10, 18, 21, 2, 2, paint);
                    canvas.drawLine(12, 15, 12, 21, paint); break;
                case "records":
                    canvas.drawRoundRect(5, 3, 19, 21, 2, 2, paint);
                    canvas.drawLine(8, 3, 8, 21, paint);
                    canvas.drawLine(11, 8, 16, 8, paint); canvas.drawLine(11, 12, 16, 12, paint);
                    canvas.drawLine(11, 16, 14, 16, paint); break;
                case "schedule":
                    canvas.drawRoundRect(4, 5, 20, 21, 2, 2, paint);
                    canvas.drawLine(4, 10, 20, 10, paint);
                    canvas.drawLine(8, 3, 8, 7, paint); canvas.drawLine(16, 3, 16, 7, paint);
                    canvas.drawLine(8, 14, 10, 14, paint); canvas.drawLine(14, 14, 16, 14, paint);
                    canvas.drawLine(8, 17, 10, 17, paint); break;
                case "ai":
                    path.moveTo(11, 3); path.quadTo(12, 10, 19, 11);
                    path.quadTo(12, 12, 11, 19); path.quadTo(10, 12, 3, 11);
                    path.quadTo(10, 10, 11, 3); path.close(); canvas.drawPath(path, paint);
                    canvas.drawLine(20, 3, 20, 7, paint); canvas.drawLine(18, 5, 22, 5, paint);
                    canvas.drawLine(20, 17, 20, 21, paint); canvas.drawLine(18, 19, 22, 19, paint); break;
                case "me":
                    canvas.drawCircle(12, 7, 4, paint);
                    path.moveTo(5, 21); path.lineTo(5, 19);
                    path.cubicTo(5, 12, 19, 12, 19, 19); path.lineTo(19, 21);
                    canvas.drawPath(path, paint); break;
                case "inbox":
                    path.moveTo(3, 10); path.lineTo(6, 4); path.lineTo(18, 4); path.lineTo(21, 10);
                    path.lineTo(21, 20); path.lineTo(3, 20); path.close(); canvas.drawPath(path, paint);
                    path.reset(); path.moveTo(3, 11); path.lineTo(8, 11); path.lineTo(10, 14);
                    path.lineTo(14, 14); path.lineTo(16, 11); path.lineTo(21, 11);
                    canvas.drawPath(path, paint); break;
                case "play":
                    path.moveTo(8, 4); path.lineTo(20, 12); path.lineTo(8, 20); path.close();
                    canvas.drawPath(path, paint); break;
                case "arrow":
                    canvas.drawLine(4, 12, 20, 12, paint);
                    path.moveTo(14, 6); path.lineTo(20, 12); path.lineTo(14, 18);
                    canvas.drawPath(path, paint); break;
                case "check":
                    path.moveTo(5, 12); path.lineTo(10, 17); path.lineTo(20, 6);
                    canvas.drawPath(path, paint); break;
                default:
                    path.moveTo(5, 21); path.cubicTo(7, 13, 12, 9, 19, 4);
                    canvas.drawPath(path, paint);
                    path.reset(); path.moveTo(7, 16); path.cubicTo(2, 6, 10, 2, 20, 3);
                    path.cubicTo(21, 13, 16, 20, 7, 16); canvas.drawPath(path, paint);
                    break;
            }
            canvas.restoreToCount(checkpoint);
        }
    }

    /** Scalable landscape for the daily summary. Stays out of the text column. */
    static final class Island extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path land = new Path();
        private final boolean night;
        public Island(Context context, android.util.AttributeSet attrs) {
            super(context, attrs);night=false;
            setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        Island(Context context,boolean night) {
            super(context);
            this.night=night;
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        private void line(Canvas c,float x,float y,float w,int color){
            paint.setColor(color);paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(1.2f);
            paint.setStrokeCap(Paint.Cap.ROUND);c.drawLine(x,y,x+w,y,paint);paint.setStyle(Paint.Style.FILL);
        }
        @Override protected void onDraw(Canvas c) {
            int checkpoint=c.save();
            float scale=Math.min(getWidth()/170f,getHeight()/125f);
            c.translate(getWidth()-170*scale,getHeight()-125*scale);
            c.scale(scale,scale);
            paint.setColor(night?0xFFE2EBDC:0xFFF7BE72);
            c.drawCircle(103,38,20,paint);
            if(night){paint.setColor(0xFF1D5043);c.drawCircle(96,33,18,paint);}
            paint.setColor(0xFFE8D8AF);
            for(int i=0;i<5;i++)c.drawCircle(39+i*23,16+(i*7)%15,i%2==0?1.35f:.8f,paint);
            land.reset();land.moveTo(0,93);land.cubicTo(34,89,58,54,98,64);
            land.cubicTo(121,68,139,44,170,39);land.lineTo(170,95);land.close();
            paint.setColor(0xFF437365);c.drawPath(land,paint);
            land.reset();land.moveTo(12,95);land.cubicTo(47,94,67,66,98,72);
            land.cubicTo(121,79,146,56,170,55);land.lineTo(170,96);land.close();
            paint.setColor(0xFF7EAA8F);c.drawPath(land,paint);
            land.reset();land.moveTo(36,95);land.cubicTo(73,93,74,88,104,85);
            land.cubicTo(131,82,147,72,170,74);land.lineTo(170,96);land.close();
            paint.setColor(0xFFBAD1AC);c.drawPath(land,paint);
            for(int i=0;i<4;i++){
                float x=112+i*13, bottom=85-i*2;
                paint.setColor(0xFF1C5548);
                c.drawRoundRect(x-1,bottom-17,x+1,bottom+1,1,1,paint);
                float top=bottom-21-(i%3)*5;
                land.reset();land.moveTo(x,top);land.quadTo(x-2,top+2,x-8,bottom-5);
                land.lineTo(x+8,bottom-5);land.quadTo(x+3,top+3,x,top);land.close();c.drawPath(land,paint);
            }
            paint.setColor(0xFFF8E7BD);c.drawRoundRect(75,76,91,89,1,1,paint);
            land.reset();land.moveTo(71,77);land.lineTo(83,68);land.lineTo(95,77);land.close();
            paint.setColor(0xFFDD9466);c.drawPath(land,paint);
            paint.setColor(0xFF356458);c.drawRect(80,81,85,89,paint);
            line(c,16,96,148,0xFFBDD6BA);line(c,47,101,36,0xFF609381);
            line(c,105,104,31,0xFF93BDA6);line(c,76,109,21,0xFFB8CE9D);
            line(c,119,114,42,0xFF548676);line(c,31,115,25,0xFF447D6D);
            line(c,96,121,9,0xFF76A594);
            c.restoreToCount(checkpoint);
        }
    }

    static final class FocusArt extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        FocusArt(Context context) {
            super(context);
            setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int checkpoint = canvas.save();
            canvas.scale(getWidth() / 96f, getHeight() / 96f);
            paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth(1);
            paint.setColor(alpha(Color.WHITE, 28));
            canvas.drawCircle(46, 49, 35, paint); canvas.drawCircle(46, 49, 43, paint);
            canvas.drawLine(3, 49, 89, 49, paint); canvas.drawLine(46, 6, 46, 92, paint);
            paint.setStyle(Paint.Style.FILL); paint.setColor(AMBER);
            canvas.drawCircle(73, 24, 10, paint);
            path.reset(); path.moveTo(32, 68); path.cubicTo(19, 43, 38, 27, 62, 28);
            path.cubicTo(65, 55, 51, 74, 32, 68); path.close();
            paint.setColor(0xFFD7E5D7); canvas.drawPath(path, paint);
            paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth(2.2f);
            paint.setStrokeCap(Paint.Cap.ROUND); paint.setColor(0xFF3D6850);
            path.reset(); path.moveTo(25, 82); path.cubicTo(31, 61, 45, 44, 57, 34);
            canvas.drawPath(path, paint);
            canvas.restoreToCount(checkpoint);
        }
    }
}

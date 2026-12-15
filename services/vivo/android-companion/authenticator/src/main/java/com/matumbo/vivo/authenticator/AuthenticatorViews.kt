package com.matumbo.vivo.authenticator

import android.content.Context
import android.graphics.Color
import android.content.res.ColorStateList
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.ProgressBar
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.text.InputFilter
import android.text.InputType
import androidx.core.graphics.toColorInt
import androidx.core.widget.doAfterTextChanged
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.math.roundToInt

internal class AuthenticatorViews(private val context: Context, private val onEdit: () -> Unit) {
    val ink = "#13383B".toColorInt()
    val muted = "#496568".toColorInt()
    val accent = "#006D64".toColorInt()
    private val paper = "#F9FCFB".toColorInt()
    private val mint = "#E1F2EE".toColorInt()
    private val outline = "#BDD5D1".toColorInt()
    private val rust = "#984423".toColorInt()
    private val panel = Color.WHITE
    private val wide get() = context.resources.configuration.screenWidthDp >= 720
    private val gutter get() = dp(if (wide) 26 else 20)

    val root = ScrollView(context).apply {
        setBackgroundColor(paper)
        isFillViewport = true
        isSaveFromParentEnabled = false
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        if (Build.VERSION.SDK_INT >= 30) {
            importantForContentCapture = View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS
        }
        setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val safe = insets.getInsets(WindowInsets.Type.systemBars() or
                    WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            } else {
                @Suppress("DEPRECATION")
                view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            }
            insets
        }
    }
    private val layout = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        isFocusableInTouchMode = true
        root.addView(this, FrameLayout.LayoutParams(-1, -2, Gravity.TOP or Gravity.CENTER_HORIZONTAL))
    }
    private lateinit var body: LinearLayout
    private val fields = mutableListOf<EditText>()

    fun dp(value: Int): Int = (value * context.resources.displayMetrics.density).roundToInt()

    fun clear() {
        fields.forEach { it.text.clear() }
        fields.clear()
        layout.removeAllViews()
        root.scrollTo(0, 0)
    }

    private fun strip(parent: LinearLayout) = LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        parent.addView(this, row(0))
    }

    private fun icon(textView: TextView, resource: Int, size: Int) {
        val drawable = requireNotNull(context.getDrawable(resource)).mutate()
        drawable.setBounds(0, 0, dp(size), dp(size))
        if (resource != R.drawable.vivo_authenticator) drawable.setTint(textView.currentTextColor)
        textView.setCompoundDrawablesRelative(drawable, null, null, null)
        textView.compoundDrawablePadding = dp(8)
    }

    fun header(title: String, category: String, locked: Boolean, onLock: () -> Unit) {
        val toolbar = strip(layout).apply {
            setPadding(gutter, dp(6), gutter, dp(6))
            minimumHeight = dp(62)
        }
        label("maTumbo", 17, ink, toolbar, true).apply {
            icon(this, R.drawable.vivo_authenticator, 30)
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        if (locked) {
            label("Locked", 14, accent, toolbar, true).apply {
                icon(this, R.drawable.ic_lock, 17)
                layoutParams = LinearLayout.LayoutParams(-2, -2)
            }
        } else {
            button("Lock", parent = toolbar, action = onLock).apply {
                icon(this, R.drawable.ic_lock, 18)
                layoutParams = LinearLayout.LayoutParams(-2, -2)
            }
        }
        divider(layout)

        // Keep the reference's object stage and inspector side by side on tablets.
        val spread = LinearLayout(context).apply {
            orientation = if (wide) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            layout.addView(this, LinearLayout.LayoutParams(-1, -2, if (wide) 1f else 0f))
        }
        val stage = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(mint)
            setPadding(gutter, dp(14), gutter, dp(14))
            spread.addView(this, if (wide) LinearLayout.LayoutParams(0, -1, 1.12f) else row(0))
        }
        val objectView = ImageView(context).apply {
            setImageResource(R.drawable.studio_vault)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        val featured = locked || wide
        val stageTitle = if (featured) stage else strip(stage)
        label("VIVO   /   AUTHENTICATOR", 11, accent, stageTitle, true).apply {
            letterSpacing = .13f
            if (!featured) layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        if (featured) {
            val h = if (wide) 286 else (context.resources.configuration.screenHeightDp * .33f).roundToInt().coerceIn(145, 320)
            stage.addView(objectView, LinearLayout.LayoutParams(-1, dp(h)).apply {
                topMargin = dp(12)
                bottomMargin = dp(10)
            })
        } else stageTitle.addView(objectView, dp(65), dp(54))

        body = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(gutter, dp(16), gutter, dp(24))
            spread.addView(this, if (wide) LinearLayout.LayoutParams(0, -2, 1f) else row(0))
        }
        label(category, 13, rust, body, true).letterSpacing = .045f
        label(title, 29, ink, body).apply {
            typeface = Typeface.SERIF
            isAccessibilityHeading = true
        }
        layout.requestFocus()
    }

    fun tabs(approvals: Boolean, showCodes: () -> Unit, showApprovals: () -> Unit) {
        val tabs = strip(body).apply { setPadding(0, dp(14), 0, dp(8)) }
        listOf("Codes" to showCodes, "Approvals" to showApprovals).forEachIndexed { index, (name, action) ->
            val selected = (index == 1) == approvals
            button(name, selected, tabs) { if (!selected) action() }.apply {
                isSelected = selected
                layoutParams = LinearLayout.LayoutParams(0, -2, 1f).apply {
                    if (index == 1) marginStart = dp(8)
                }
            }
        }
    }

    private fun divider(parent: LinearLayout) {
        parent.addView(View(context).apply { setBackgroundColor(outline) }, -1, dp(1))
    }

    fun timeBar(parent: LinearLayout, period: Int) =
        ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = period
            progressTintList = ColorStateList.valueOf(accent)
            progressBackgroundTintList = ColorStateList.valueOf(mint)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            parent.addView(this, LinearLayout.LayoutParams(-1, dp(10)).apply { topMargin = dp(4) })
        }

    fun policy() {
        val policy = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            body.addView(this, row(20))
        }
        divider(policy)
        label("Automatic lock", 14, ink, policy, true).setPadding(0, dp(8), 0, 0)
        label("After 2 minutes idle or 9 minutes per session", 14, muted, policy)
    }

    fun note(text: String) = label(text, 15, muted).apply {
        setLineSpacing(dp(3).toFloat(), 1f)
        setPadding(0, dp(4), 0, dp(6))
    }

    fun label(text: String, size: Int, color: Int, parent: LinearLayout = body,
              bold: Boolean = false): TextView =
        TextView(context).apply {
            this.text = text
            textSize = size.toFloat()
            setTextColor(color)
            if (bold) setTypeface(typeface, Typeface.BOLD)
            isSaveEnabled = false
            parent.addView(this, row())
        }

    fun card(): LinearLayout = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        background = shape(panel, outline)
        setPadding(dp(14), dp(8), dp(14), dp(14))
        body.addView(this, row(10))
    }

    fun button(text: String, primary: Boolean = false, parent: LinearLayout = body, action: () -> Unit) =
        Button(context).apply {
            this.text = text
            isAllCaps = false
            textSize = 15f
            letterSpacing = 0f
            val danger = text.startsWith("Remove ")
            setTextColor(when { primary -> Color.WHITE; danger -> rust; else -> accent })
            val surface = shape(if (primary) accent else panel, if (primary) accent else outline)
            background = RippleDrawable(ColorStateList.valueOf(0x30569F95), surface, null)
            stateListAnimator = null
            minHeight = dp(48)
            setPadding(dp(14), dp(8), dp(14), dp(8))
            filterTouchesWhenObscured = true
            if (text == "Scan QR code") icon(this, R.drawable.ic_camera, 22)
            if (text == "Unlock") icon(this, R.drawable.ic_lock_open, 21)
            setOnClickListener { action() }
            parent.addView(this, row(10))
        }

    fun input(title: String, hintText: String = "", sensitive: Boolean = false,
              numeric: Boolean = false, maxLength: Int = 256, multiline: Boolean = false): EditText {
        val caption = label(title, 15, muted, body, true)
        return EditText(context).apply {
            id = View.generateViewId()
            caption.labelFor = id
            hint = hintText
            isSaveEnabled = false
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
            setSingleLine(!multiline)
            inputType = when {
                numeric -> InputType.TYPE_CLASS_NUMBER
                sensitive -> InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                else -> InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            } or (if (multiline) InputType.TYPE_TEXT_FLAG_MULTI_LINE else 0)
            if (multiline) maxLines = 4
            imeOptions = EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING or EditorInfo.IME_FLAG_NO_EXTRACT_UI
            filters = arrayOf(InputFilter.LengthFilter(maxLength))
            setTextColor(ink)
            setHintTextColor(muted)
            minHeight = dp(48)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            background = shape(panel, outline)
            body.addView(this, row())
            fields.add(this)
            doAfterTextChanged { if (isFocused) onEdit() }
        }
    }

    fun custom(view: View, height: Int) {
        body.addView(view, LinearLayout.LayoutParams(-1, dp(height)).apply { topMargin = dp(12) })
    }

    private fun row(spacing: Int = 4) = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(spacing) }
    private fun shape(fill: Int, edge: Int) = GradientDrawable().apply {
        setColor(fill)
        setStroke(dp(1), edge)
        cornerRadius = dp(9).toFloat()
    }
}

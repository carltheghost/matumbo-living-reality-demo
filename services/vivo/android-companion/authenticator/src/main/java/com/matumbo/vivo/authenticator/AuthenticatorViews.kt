package com.matumbo.vivo.authenticator

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.text.InputFilter
import android.text.InputType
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
    val background = Color.rgb(16, 24, 29)
    val ink = Color.rgb(239, 246, 244)
    val muted = Color.rgb(184, 201, 201)
    val accent = Color.rgb(140, 235, 215)
    private val panel = Color.rgb(29, 43, 48)
    private val outline = Color.rgb(69, 91, 95)

    val root = ScrollView(context).apply {
        setBackgroundColor(this@AuthenticatorViews.background)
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
    private val body = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(22), dp(24), dp(22), dp(28))
        isFocusableInTouchMode = true
        root.addView(this)
    }
    private val fields = mutableListOf<EditText>()

    fun dp(value: Int): Int = (value * context.resources.displayMetrics.density).roundToInt()

    fun clear() {
        fields.forEach { it.text.clear() }
        fields.clear()
        body.removeAllViews()
        root.scrollTo(0, 0)
    }

    fun header(text: String) {
        label(text, 29, ink, body, true).apply { isAccessibilityHeading = true }
        body.requestFocus()
    }

    fun section(text: String) {
        label(text, 20, ink, body, true).apply {
            setPadding(0, dp(18), 0, 0)
            isAccessibilityHeading = true
        }
    }

    fun note(text: String) = label(text, 15, muted)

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

    fun button(text: String, primary: Boolean = false, parent: LinearLayout = body, action: () -> Unit) {
        Button(context).apply {
            this.text = text
            isAllCaps = false
            setTextColor(if (primary) this@AuthenticatorViews.background else accent)
            background = shape(if (primary) accent else panel, if (primary) accent else outline)
            minHeight = dp(48)
            setPadding(dp(10), dp(6), dp(10), dp(6))
            filterTouchesWhenObscured = true
            setOnClickListener { action() }
            parent.addView(this, row(8))
        }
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
        cornerRadius = dp(10).toFloat()
    }
}

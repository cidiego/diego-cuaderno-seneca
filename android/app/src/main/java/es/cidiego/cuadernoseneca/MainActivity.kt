package es.cidiego.cuadernoseneca

import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.security.KeyChain
import android.view.View
import android.webkit.ClientCertRequest
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.button.MaterialButton
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.android.material.snackbar.Snackbar
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private lateinit var progreso: LinearProgressIndicator
    private lateinit var barra: View
    private lateinit var prefs: SharedPreferences
    private val hilo = Handler(Looper.getMainLooper())
    private var script = ""
    private var subida: ValueCallback<Array<Uri>>? = null
    private var ultimoAtras = 0L

    // Grabación de un acceso directo (los toques en el menú de Séneca)
    private var grabando: Atajo? = null
    private val pasosGrabados = JSONArray()
    private var avisoGrabando: Snackbar? = null

    // Reproducción de un acceso directo
    private var ruta: JSONArray? = null
    private var rutaIdx = 0
    private var rutaHasta = 0L
    private var cargando = false

    private val selectorArchivos =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
            subida?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
            subida = null
        }

    private data class Atajo(val boton: Int, val clave: String, val nombre: String)

    private val atajos = listOf(
        Atajo(R.id.b_presencia, "atajo_presencia", "Control presencial"),
        Atajo(R.id.b_lista, "atajo_lista", "Pasar lista"),
        Atajo(R.id.b_cuaderno, "atajo_cuaderno", "Cuaderno 1"),
        Atajo(R.id.b_cuaderno2, "atajo_cuaderno2", "Cuaderno 2"),
        Atajo(R.id.b_cuaderno3, "atajo_cuaderno3", "Cuaderno 3"),
    )

    companion object {
        const val HOST = "seneca.juntadeandalucia.es"
        const val INICIO = "https://seneca.juntadeandalucia.es/seneca/"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        prefs = getSharedPreferences("ajustes", MODE_PRIVATE)
        AppCompatDelegate.setDefaultNightMode(
            if (prefs.getBoolean("oscuro", true)) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        )
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        web = findViewById(R.id.web)
        progreso = findViewById(R.id.progreso)
        barra = findViewById(R.id.barra)

        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false
        val raiz = findViewById<View>(R.id.raiz)
        ViewCompat.setOnApplyWindowInsetsListener(raiz) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            barra.visibility = if (insets.isVisible(WindowInsetsCompat.Type.ime())) View.GONE else View.VISIBLE
            WindowInsetsCompat.CONSUMED
        }

        prepararScript()
        configurarWeb()
        configurarBarra()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) { web.goBack(); return }
                val ahora = System.currentTimeMillis()
                if (ahora - ultimoAtras < 2000) finish()
                else { ultimoAtras = ahora; aviso("Pulsa otra vez para salir") }
            }
        })

        if (savedInstanceState != null) web.restoreState(savedInstanceState) else web.loadUrl(INICIO)

        if (!prefs.getBoolean("ayuda_ruta_vista", false)) {
            AlertDialog.Builder(this)
                .setTitle("Accesos directos de la barra inferior")
                .setMessage(
                    "Para preparar un botón (Presencia, Pasar lista o Cuaderno), MANTENLO PULSADO y pulsa «Grabar».\n\n" +
                    "Después entra en la pantalla por el menú de Séneca, como siempre, y pulsa «Terminar».\n\n" +
                    "La app recordará ese recorrido y lo hará sola cada vez que toques el botón."
                )
                .setPositiveButton("Entendido") { _, _ -> prefs.edit().putBoolean("ayuda_ruta_vista", true).apply() }
                .show()
        }
    }

    // ---------- Script de la extensión ----------

    private fun leer(nombre: String): String =
        try { assets.open(nombre).bufferedReader().use { it.readText() } } catch (e: Exception) { "" }

    private fun prepararScript() {
        val css = leer("styles.css") + "\n" + leer("app.css")
        script = """
(function () {
  if (location.hostname !== '$HOST' || window.__snApp) return;
  window.__snApp = true;
  var css = ${JSONObject.quote(css)};
  function correr() {
    document.documentElement.classList.add('sn-app');
    var st = document.createElement('style');
    st.id = 'sn-app-css';
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
    try {
${leer("content.js")}
    } catch (e) { console.error('Diego Cuaderno Seneca', e); }
    try {
${leer("app.js")}
    } catch (e) { console.error('Diego Cuaderno Seneca (app)', e); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', correr);
  else correr();
})();
"""
    }

    // ---------- WebView ----------

    private fun configurarWeb() {
        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.loadWithOverviewMode = true
        s.useWideViewPort = true
        s.setSupportZoom(true)
        s.builtInZoomControls = true
        s.displayZoomControls = false
        s.javaScriptCanOpenWindowsAutomatically = true
        s.setSupportMultipleWindows(false)
        s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        s.textZoom = prefs.getInt("texto", 100)
        aplicarAgente()

        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(s, true)
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)

        // Canal con la página: solo lo ven las páginas de Séneca
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "DCSApp", setOf("https://$HOST"),
                object : WebViewCompat.WebMessageListener {
                    override fun onPostMessage(
                        view: WebView, message: WebMessageCompat, sourceOrigin: Uri,
                        isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy
                    ) {
                        val texto = message.data ?: return
                        val d = try { JSONObject(texto) } catch (e: Exception) { return }
                        mensaje(d, isMainFrame, replyProxy)
                    }
                })
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, script, setOf("https://$HOST"))
        }

        web.webViewClient = Cliente()
        web.webChromeClient = Cromo()
        web.setDownloadListener { url, ua, cd, mime, _ -> descargar(url, ua, cd, mime) }
    }

    private fun aplicarAgente() {
        val base = WebSettings.getDefaultUserAgent(this)
        web.settings.userAgentString = if (prefs.getBoolean("escritorio", true)) {
            base.replace(Regex("\\(Linux; Android[^)]*\\)"), "(X11; Linux x86_64)")
                .replace(" Mobile", "")
                .replace("Version/4.0 ", "")
        } else base
    }

    // ---------- Mensajes desde la página ----------

    private fun mensaje(d: JSONObject, principal: Boolean, respuesta: JavaScriptReplyProxy) {
        when (d.optString("tipo")) {
            "clic" -> grabarPaso(d)
            "listo" -> if (principal) continuarRuta()
            "paso" -> rutaIdx = d.optInt("i") + 1
            "ruta" -> finRuta(d)
            "pideLogin" -> responderLogin(respuesta)
            "autologin" -> aviso("Rellenando tu inicio de sesión…")
            "credenciales" -> ofrecerGuardarLogin(d.optString("u"), d.optString("p"))
        }
    }

    // ---------- Inicio de sesión guardado ----------

    private fun responderLogin(respuesta: JavaScriptReplyProxy) {
        if (prefs.getString("login_u", null) == null) return
        val u = Caja.descifrar(prefs.getString("login_u", null))
        val p = Caja.descifrar(prefs.getString("login_p", null))
        if (u == null || p == null) { aviso("No he podido leer el inicio de sesión guardado; vuelve a guardarlo"); return }
        val r = JSONObject().put("tipo", "login").put("u", u).put("p", p)
            .put("auto", prefs.getBoolean("login_auto", true))
        respuesta.postMessage(r.toString())
    }

    private fun pedirLoginManual() {
        val caja = android.widget.LinearLayout(this).apply {
            orientation = android.widget.LinearLayout.VERTICAL
            setPadding(56, 24, 56, 0)
        }
        val eu = EditText(this).apply {
            hint = "Usuario"
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
        }
        val ep = EditText(this).apply {
            hint = "Clave"
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        caja.addView(eu); caja.addView(ep)
        AlertDialog.Builder(this)
            .setTitle("Guardar inicio de sesión")
            .setMessage("Se guardan cifrados en este dispositivo y la app entrará sola.")
            .setView(caja)
            .setPositiveButton("Guardar") { _, _ ->
                val u = eu.text.toString().trim(); val p = ep.text.toString()
                val cu = Caja.cifrar(u); val cp = Caja.cifrar(p)
                if (u.isNotEmpty() && p.isNotEmpty() && cu != null && cp != null) {
                    prefs.edit().putString("login_u", cu).putString("login_p", cp).remove("login_no_preguntar").apply()
                    aviso("Inicio de sesión guardado")
                } else aviso("No se ha guardado: faltan datos")
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun ofrecerGuardarLogin(u: String, p: String) {
        if (u.isBlank() || p.isBlank()) return
        val guardadoU = Caja.descifrar(prefs.getString("login_u", null))
        val guardadoP = Caja.descifrar(prefs.getString("login_p", null))
        if (u == guardadoU && p == guardadoP) return
        if (guardadoU == null && prefs.getBoolean("login_no_preguntar", false)) return
        AlertDialog.Builder(this)
            .setTitle("¿Recordar el inicio de sesión?")
            .setMessage("La app guardará tu usuario y contraseña cifrados en este dispositivo y entrará en Séneca automáticamente.\n\nUsuario: $u")
            .setPositiveButton("Guardar") { _, _ ->
                val cu = Caja.cifrar(u)
                val cp = Caja.cifrar(p)
                if (cu != null && cp != null) {
                    prefs.edit().putString("login_u", cu).putString("login_p", cp).apply()
                    aviso("Inicio de sesión guardado")
                } else aviso("No se pudo guardar en este dispositivo")
            }
            .setNegativeButton("Ahora no") { _, _ -> prefs.edit().putBoolean("login_no_preguntar", true).apply() }
            .show()
    }

    // ---------- Accesos directos: grabar y repetir el recorrido ----------

    private fun nombre(a: Atajo) = prefs.getString(a.clave + "_nombre", null) ?: a.nombre

    private fun configurarBarra() {
        for (a in atajos) {
            val b = findViewById<MaterialButton>(a.boton)
            b.text = nombre(a)
            b.setOnClickListener { if (grabando == null) abrirAtajo(a) else aviso("Pulsa «Terminar» para acabar la grabación") }
            b.setOnLongClickListener { if (grabando == null) prepararGrabacion(a); true }
        }
        findViewById<MaterialButton>(R.id.b_mas).setOnClickListener { menu() }
    }

    private fun prepararGrabacion(a: Atajo) {
        AlertDialog.Builder(this)
            .setTitle("Grabar «${nombre(a)}»")
            .setMessage(
                "1. Pulsa «Grabar».\n" +
                "2. Entra en la pantalla por el menú de Séneca, como haces siempre.\n" +
                "3. Cuando estés en ella, pulsa «Terminar» (abajo)."
            )
            .setPositiveButton("Grabar") { _, _ -> empezarGrabacion(a) }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun empezarGrabacion(a: Atajo) {
        grabando = a
        while (pasosGrabados.length() > 0) pasosGrabados.remove(0)
        val sb = Snackbar.make(web, "● Grabando «${nombre(a)}»…", Snackbar.LENGTH_INDEFINITE)
        sb.setAnchorView(barra)
        sb.setAction("Terminar") { terminarGrabacion() }
        sb.show()
        avisoGrabando = sb
    }

    private fun grabarPaso(d: JSONObject) {
        if (grabando == null) return
        val t = d.optString("t")
        val s = d.optString("s")
        val v = d.optString("v", "")
        if (t.isEmpty() && s.isEmpty()) return
        val n = pasosGrabados.length()
        if (n > 0) {
            val u = pasosGrabados.getJSONObject(n - 1)
            if (u.optString("t") == t && u.optString("s") == s && u.optString("v", "") == v) return
        }
        val paso = JSONObject().put("t", t).put("s", s)
        if (d.has("v")) paso.put("v", v).put("o", d.optString("o"))
        pasosGrabados.put(paso)
        avisoGrabando?.setText("● Grabando: " + describir(pasosGrabados))
    }

    private fun describir(p: JSONArray): String =
        (0 until p.length()).joinToString(" › ") {
            val x = p.getJSONObject(it)
            if (x.has("v")) "[${x.optString("o")}]" else x.optString("t").ifEmpty { "(icono)" }
        }

    private fun terminarGrabacion() {
        val a = grabando ?: return
        grabando = null
        avisoGrabando?.dismiss()
        avisoGrabando = null
        if (pasosGrabados.length() == 0) { aviso("No se grabó ningún toque. Vuelve a intentarlo."); return }
        val copia = JSONArray(pasosGrabados.toString())
        val campo = EditText(this)
        campo.setText(nombre(a))
        campo.setSelectAllOnFocus(true)
        campo.maxLines = 1
        val marco = FrameLayout(this)
        val m = (20 * resources.displayMetrics.density).toInt()
        marco.setPadding(m, 0, m, 0)
        marco.addView(campo)
        AlertDialog.Builder(this)
            .setTitle("Guardar acceso")
            .setMessage("Recorrido grabado:\n\n" + describir(copia) + "\n\nNombre del botón:")
            .setView(marco)
            .setPositiveButton("Guardar") { _, _ ->
                val n = campo.text.toString().trim().ifEmpty { a.nombre }.take(14)
                prefs.edit().putString(a.clave + "_ruta", copia.toString()).putString(a.clave + "_nombre", n).apply()
                findViewById<MaterialButton>(a.boton).text = n
                aviso("Guardado. Un toque te llevará allí.")
            }
            .setNegativeButton("Descartar", null)
            .show()
    }

    private fun abrirAtajo(a: Atajo) {
        val guardada = prefs.getString(a.clave + "_ruta", null)
        if (guardada == null) {
            AlertDialog.Builder(this)
                .setTitle(nombre(a))
                .setMessage("Todavía no has grabado este acceso.\n\nMantén pulsado el botón y pulsa «Grabar».")
                .setPositiveButton("Vale", null)
                .show()
            return
        }
        ruta = JSONArray(guardada)
        rutaIdx = 0
        rutaHasta = System.currentTimeMillis() + 60000
        ejecutarRuta()
    }

    private fun ejecutarRuta() {
        val r = ruta ?: return
        if (System.currentTimeMillis() > rutaHasta) { ruta = null; return }
        val resto = JSONArray()
        for (i in rutaIdx until r.length()) resto.put(r.get(i))
        if (resto.length() == 0) { ruta = null; return }
        web.evaluateJavascript("window.__snRuta ? window.__snRuta($resto, $rutaIdx) : 'no'") { res ->
            if (res == "\"no\"") hilo.postDelayed({ ejecutarRuta() }, 700)
        }
    }

    /** Tras cambiar de página en mitad del recorrido, sigue con los pasos que faltan. */
    private fun continuarRuta() {
        val r = ruta ?: return
        if (rutaIdx < r.length()) hilo.postDelayed({ ejecutarRuta() }, 500)
    }

    private fun finRuta(d: JSONObject) {
        val r = ruta ?: return
        val i = d.optInt("i")
        if (d.optBoolean("ok")) { ruta = null; return }
        // Si Séneca está cargando otra página, el recorrido sigue cuando termine
        if (cargando && System.currentTimeMillis() < rutaHasta) return
        ruta = null
        val paso = r.optJSONObject(i)?.let { if (it.has("v")) "[" + it.optString("o") + "]" else it.optString("t") }
            .orEmpty().ifEmpty { "un icono" }
        val diag = JSONObject()
            .put("version", BuildConfig.VERSION_NAME)
            .put("pasoFallido", i)
            .put("recorrido", r)
            .put("marcos", d.optInt("marcos"))
            .put("url", d.optString("url"))
            .put("visibles", d.optJSONArray("visibles") ?: JSONArray())
            .put("selects", d.optJSONArray("selects") ?: JSONArray())
        AlertDialog.Builder(this)
            .setTitle("No encuentro «$paso»")
            .setMessage(
                "Paso ${i + 1} de ${r.length()}:\n" + describir(r) + "\n\n" +
                (if (i == 0) "¿Has iniciado sesión en Séneca? " else "") +
                "Puedes volver a grabar el acceso, o copiar los datos y pegárselos a Claude."
            )
            .setPositiveButton("Copiar para Claude") { _, _ ->
                val cm = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
                cm.setPrimaryClip(android.content.ClipData.newPlainText("Diagnóstico Cuaderno Séneca", diag.toString(1)))
                aviso("Copiado. Pégalo en el chat con Claude.")
            }
            .setNegativeButton("Cerrar", null)
            .show()
    }

    // ---------- Clientes del WebView ----------

    private inner class Cliente : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url
            if (u.scheme == "http" || u.scheme == "https") return false
            try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (e: ActivityNotFoundException) { }
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            cargando = true
            progreso.visibility = View.VISIBLE
        }

        override fun onPageFinished(view: WebView, url: String?) {
            cargando = false
            progreso.visibility = View.GONE
            view.evaluateJavascript(script, null)
            CookieManager.getInstance().flush()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            val sb = Snackbar.make(web, "No se pudo cargar Séneca. Revisa la conexión.", Snackbar.LENGTH_INDEFINITE)
            sb.setAnchorView(barra)
            sb.setAction("Reintentar") { web.reload() }
            sb.show()
        }

        override fun onReceivedClientCertRequest(view: WebView, request: ClientCertRequest) {
            KeyChain.choosePrivateKeyAlias(this@MainActivity, { alias ->
                if (alias == null) { request.cancel(); return@choosePrivateKeyAlias }
                Thread {
                    try {
                        val clave = KeyChain.getPrivateKey(this@MainActivity, alias)
                        val cadena = KeyChain.getCertificateChain(this@MainActivity, alias)
                        if (clave != null && cadena != null) request.proceed(clave, cadena) else request.cancel()
                    } catch (e: Exception) { request.cancel() }
                }.start()
            }, request.keyTypes, request.principals, request.host, request.port, null)
        }
    }

    private inner class Cromo : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            progreso.setProgressCompat(newProgress, true)
            progreso.visibility = if (newProgress < 100) View.VISIBLE else View.GONE
        }

        override fun onShowFileChooser(
            webView: WebView, filePathCallback: ValueCallback<Array<Uri>>, fileChooserParams: FileChooserParams
        ): Boolean {
            subida?.onReceiveValue(null)
            subida = filePathCallback
            return try { selectorArchivos.launch(fileChooserParams.createIntent()); true }
            catch (e: ActivityNotFoundException) { subida = null; false }
        }
    }

    private fun descargar(url: String, ua: String, cd: String?, mime: String?) {
        if (!url.startsWith("http")) { aviso("Esta descarga no se puede guardar desde la app. Usa «Más › Abrir en el navegador»."); return }
        val nombre = URLUtil.guessFileName(url, cd, mime)
        val req = DownloadManager.Request(Uri.parse(url))
        req.setMimeType(mime)
        CookieManager.getInstance().getCookie(url)?.let { req.addRequestHeader("Cookie", it) }
        req.addRequestHeader("User-Agent", ua)
        req.setTitle(nombre)
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, nombre)
        else req.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, nombre)
        (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
        aviso("Descargando $nombre")
    }

    // ---------- Menú «Más» ----------

    private fun menu() {
        val escritorio = prefs.getBoolean("escritorio", true)
        val oscuro = prefs.getBoolean("oscuro", true)
        val hayLogin = prefs.getString("login_u", null) != null
        val auto = prefs.getBoolean("login_auto", true)
        val opciones = mutableListOf<Pair<String, () -> Unit>>()
        opciones.add("Opciones de la extensión (D)" to {
            web.evaluateJavascript("window.__snPanel ? window.__snPanel() : 'no'") { r ->
                if (r == "\"no\"") aviso("Abre una página de Séneca para ver las opciones")
            }
        })
        opciones.add("Inicio de Séneca" to { web.loadUrl(INICIO) })
        opciones.add("Recargar" to { web.reload() })
        opciones.add("Tamaño del texto (${web.settings.textZoom} %)" to { elegirTexto() })
        opciones.add((if (oscuro) "Modo oscuro: activado" else "Modo oscuro: desactivado") to {
            prefs.edit().putBoolean("oscuro", !oscuro).apply()
            AppCompatDelegate.setDefaultNightMode(
                if (!oscuro) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
            )
        })
        opciones.add((if (escritorio) "Vista de escritorio: activada" else "Vista de escritorio: desactivada") to {
            prefs.edit().putBoolean("escritorio", !escritorio).apply()
            aplicarAgente()
            web.reload()
        })
        opciones.add("Diagnóstico del inicio de sesión" to {
            web.evaluateJavascript("window.__snDiagLogin ? window.__snDiagLogin() : null") { r ->
                val txt = if (r == null || r == "null") "El script de la app no está activo en esta página: " + (web.url ?: "")
                    else org.json.JSONTokener(r).nextValue().toString()
                val cm = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
                cm.setPrimaryClip(android.content.ClipData.newPlainText("Diagnóstico login", txt))
                aviso("Copiado. Pégalo en el chat con Claude.")
            }
        })
        opciones.add((if (hayLogin) "Cambiar usuario y contraseña" else "Escribir usuario y contraseña para guardarlos") to { pedirLoginManual() })
        if (hayLogin) {
            opciones.add((if (auto) "Entrar automáticamente: sí" else "Entrar automáticamente: no") to {
                prefs.edit().putBoolean("login_auto", !auto).apply()
            })
            opciones.add("Olvidar usuario y contraseña" to {
                prefs.edit().remove("login_u").remove("login_p").remove("login_no_preguntar").apply()
                aviso("Usuario y contraseña olvidados")
            })
        } else if (prefs.getBoolean("login_no_preguntar", false)) {
            opciones.add("Ofrecer guardar el inicio de sesión" to {
                prefs.edit().remove("login_no_preguntar").apply()
                aviso("La próxima vez que entres te lo preguntará")
            })
        }
        opciones.add("Abrir esta página en el navegador" to {
            web.url?.let { u -> try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u))) } catch (e: ActivityNotFoundException) { } }
        })
        opciones.add("Borrar los accesos grabados" to {
            AlertDialog.Builder(this)
                .setMessage("¿Borrar todos los accesos de la barra inferior?")
                .setPositiveButton("Borrar") { _, _ ->
                    val e = prefs.edit()
                    atajos.forEach { e.remove(it.clave); e.remove(it.clave + "_ruta"); e.remove(it.clave + "_nombre") }
                    e.apply()
                    atajos.forEach { findViewById<MaterialButton>(it.boton).text = it.nombre }
                    aviso("Accesos borrados")
                }
                .setNegativeButton("Cancelar", null).show()
        })
        opciones.add("Acerca de" to {
            AlertDialog.Builder(this)
                .setTitle("Cuaderno Séneca ${BuildConfig.VERSION_NAME}")
                .setMessage(
                    "Abre Séneca con las mejoras de la extensión Diego Cuaderno Seneca.\n\n" +
                    "No es una aplicación oficial ni está afiliada a la Junta de Andalucía. " +
                    "No envía datos a nadie: todo, incluida la contraseña si la guardas, se queda cifrado en el dispositivo."
                )
                .setPositiveButton("Cerrar", null).show()
        })
        AlertDialog.Builder(this)
            .setItems(opciones.map { it.first }.toTypedArray()) { _, i -> opciones[i].second() }
            .show()
    }

    private fun elegirTexto() {
        val valores = intArrayOf(80, 90, 100, 115, 130, 150)
        val etiquetas = valores.map { "$it %" }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Tamaño del texto")
            .setSingleChoiceItems(etiquetas, valores.indexOf(web.settings.textZoom)) { d, i ->
                web.settings.textZoom = valores[i]
                prefs.edit().putInt("texto", valores[i]).apply()
                d.dismiss()
            }
            .show()
    }

    private fun aviso(t: String) = Toast.makeText(this, t, Toast.LENGTH_SHORT).show()

    // ---------- Ciclo de vida ----------

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onResume() { super.onResume(); web.onResume() }

    override fun onPause() {
        CookieManager.getInstance().flush()
        web.onPause()
        super.onPause()
    }
}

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
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.webkit.WebSettingsCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.button.MaterialButton
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.android.material.snackbar.Snackbar
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private lateinit var progreso: LinearProgressIndicator
    private lateinit var barra: View
    private lateinit var prefs: SharedPreferences
    private var script = ""
    private var subida: ValueCallback<Array<Uri>>? = null
    private var ultimoAtras = 0L

    private val selectorArchivos =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
            subida?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
            subida = null
        }

    /** Botones de la barra inferior que guardan una página de Séneca. */
    private data class Atajo(val boton: Int, val clave: String, val nombre: String)

    private val atajos = listOf(
        Atajo(R.id.b_presencia, "atajo_presencia", "Control presencial"),
        Atajo(R.id.b_lista, "atajo_lista", "Pasar lista"),
        Atajo(R.id.b_cuaderno, "atajo_cuaderno", "Cuaderno del profesorado"),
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

        // Barras del sistema: iconos claros sobre el azul y la barra inferior oculta con el teclado abierto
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

        if (!prefs.getBoolean("ayuda_vista", false)) {
            AlertDialog.Builder(this)
                .setTitle("Atajos de la barra inferior")
                .setMessage(
                    "Entra en Séneca y navega hasta el Control presencial, la pantalla de pasar lista o el Cuaderno.\n\n" +
                    "Cuando estés en esa página, MANTÉN PULSADO el botón correspondiente de la barra inferior para guardarla. " +
                    "Desde entonces, un toque te llevará directamente allí."
                )
                .setPositiveButton("Entendido") { _, _ -> prefs.edit().putBoolean("ayuda_vista", true).apply() }
                .show()
        }
    }

    // ---------- Script de la extensión ----------

    private fun leer(nombre: String): String =
        try { assets.open(nombre).bufferedReader().use { it.readText() } } catch (e: Exception) { "" }

    /** Junta styles.css + content.js de la extensión y los añadidos para móvil en un solo script. */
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

        // Modo oscuro: el WebView oscurece Séneca cuando el tema de la app es oscuro
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(s, true)
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)

        // En todos los marcos de Séneca, como la extensión (all_frames)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, script, setOf("https://$HOST"))
        }

        web.webViewClient = Cliente()
        web.webChromeClient = Cromo()
        web.setDownloadListener { url, ua, cd, mime, _ -> descargar(url, ua, cd, mime) }
    }

    /** Séneca está pensada para ordenador: por defecto se presenta como navegador de escritorio. */
    private fun aplicarAgente() {
        val base = WebSettings.getDefaultUserAgent(this)
        web.settings.userAgentString = if (prefs.getBoolean("escritorio", true)) {
            base.replace(Regex("\\(Linux; Android[^)]*\\)"), "(X11; Linux x86_64)")
                .replace(" Mobile", "")
                .replace("Version/4.0 ", "")
        } else base
    }

    private inner class Cliente : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url
            if (u.scheme == "http" || u.scheme == "https") return false
            try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (e: ActivityNotFoundException) { }
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            progreso.visibility = View.VISIBLE
        }

        override fun onPageFinished(view: WebView, url: String?) {
            progreso.visibility = View.GONE
            view.evaluateJavascript(script, null) // por si el WebView no admite scripts al inicio del documento
            CookieManager.getInstance().flush()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            Snackbar.make(web, "No se pudo cargar Séneca. Revisa la conexión.", Snackbar.LENGTH_INDEFINITE)
                .setAction("Reintentar") { web.reload() }
                .show()
        }

        // Acceso con certificado digital instalado en el dispositivo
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

    // ---------- Barra inferior ----------

    private fun configurarBarra() {
        for (a in atajos) {
            val b = findViewById<MaterialButton>(a.boton)
            b.setOnClickListener { abrirAtajo(a) }
            b.setOnLongClickListener { guardarAtajo(a); true }
        }
        findViewById<MaterialButton>(R.id.b_mas).setOnClickListener { menu() }
    }

    private fun abrirAtajo(a: Atajo) {
        val url = prefs.getString(a.clave, null)
        if (url == null) {
            AlertDialog.Builder(this)
                .setTitle(a.nombre)
                .setMessage("Todavía no has guardado esta página.\n\nAbre «${a.nombre}» en Séneca y, estando en ella, mantén pulsado este botón.")
                .setPositiveButton("Vale", null)
                .show()
        } else web.loadUrl(url)
    }

    private fun guardarAtajo(a: Atajo) {
        val url = web.url
        if (url == null || Uri.parse(url).host != HOST) { aviso("Primero abre la página en Séneca"); return }
        AlertDialog.Builder(this)
            .setTitle("Guardar «${a.nombre}»")
            .setMessage("¿Guardar la página actual para este botón?\n\n${web.title ?: url}")
            .setPositiveButton("Guardar") { _, _ ->
                prefs.edit().putString(a.clave, url).apply()
                aviso("Guardado. Un toque te traerá aquí.")
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun menu() {
        val escritorio = prefs.getBoolean("escritorio", true)
        val oscuro = prefs.getBoolean("oscuro", true)
        val opciones = arrayOf(
            "Inicio de Séneca",
            "Recargar",
            "Tamaño del texto (${web.settings.textZoom} %)",
            if (escritorio) "Vista de escritorio: activada" else "Vista de escritorio: desactivada",
            "Abrir esta página en el navegador",
            "Borrar los atajos guardados",
            "Acerca de",
            if (oscuro) "Modo oscuro: activado" else "Modo oscuro: desactivado",
        )
        AlertDialog.Builder(this)
            .setItems(opciones) { _, i ->
                when (i) {
                    0 -> web.loadUrl(INICIO)
                    1 -> web.reload()
                    2 -> elegirTexto()
                    3 -> { prefs.edit().putBoolean("escritorio", !escritorio).apply(); aplicarAgente(); web.reload() }
                    4 -> web.url?.let { try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it))) } catch (e: ActivityNotFoundException) { } }
                    5 -> AlertDialog.Builder(this)
                        .setMessage("¿Borrar los tres atajos de la barra inferior?")
                        .setPositiveButton("Borrar") { _, _ ->
                            val e = prefs.edit(); atajos.forEach { e.remove(it.clave) }; e.apply(); aviso("Atajos borrados")
                        }
                        .setNegativeButton("Cancelar", null).show()
                    6 -> AlertDialog.Builder(this)
                        .setTitle("Cuaderno Séneca ${BuildConfig.VERSION_NAME}")
                        .setMessage(
                            "Abre Séneca con las mejoras de la extensión Diego Cuaderno Seneca.\n\n" +
                            "No es una aplicación oficial ni está afiliada a la Junta de Andalucía. " +
                            "No recopila ni envía datos: todo ocurre en el dispositivo.\n\n" +
                            "El botón «D» de la esquina inferior izquierda de Séneca abre las opciones de la extensión."
                        )
                        .setPositiveButton("Cerrar", null).show()
                    7 -> {
                        prefs.edit().putBoolean("oscuro", !oscuro).apply()
                        AppCompatDelegate.setDefaultNightMode(
                            if (!oscuro) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
                        )
                    }
                }
            }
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

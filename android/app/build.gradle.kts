plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val build = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "es.cidiego.cuadernoseneca"
    compileSdk = 35
    defaultConfig {
        applicationId = "es.cidiego.cuadernoseneca"
        minSdk = 26
        targetSdk = 35
        versionCode = build
        versionName = "1.0.$build"
    }
    signingConfigs {
        create("propia") {
            storeFile = file("cuaderno.keystore")
            storePassword = "cuadernoseneca"
            keyAlias = "cuaderno"
            keyPassword = "cuadernoseneca"
        }
    }
    buildTypes {
        getByName("release") { isMinifyEnabled = false; signingConfig = signingConfigs.getByName("propia") }
        getByName("debug") { signingConfig = signingConfigs.getByName("propia") }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
    // El mismo código de la extensión de Chrome se empaqueta en la app
    sourceSets { getByName("main") { assets.srcDirs("src/main/assets", "../../extension") } }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.webkit:webkit:1.12.1")
}

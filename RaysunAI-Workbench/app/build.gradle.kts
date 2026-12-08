plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.raysun.workbench"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.raysun.workbench"
        minSdk = 24
        targetSdk = 34
        versionCode = 40
        versionName = "0.5.25"
    }

    signingConfigs {
        create("release") {
            storeFile = file("../../raysun-release.keystore")
            storePassword = "Raysun#2026#Release"
            keyAlias = "raysun"
            keyPassword = "Raysun#2026#Release"
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.okhttp)
    implementation(libs.haze)
    implementation(libs.markdown.renderer)
    debugImplementation(libs.androidx.ui.tooling)
}

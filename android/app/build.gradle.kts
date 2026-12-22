plugins {
    id("com.android.application")
}

android {
    namespace = "io.github.sapn95.pocket"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "io.github.sapn95.pocket"
        minSdk = 30
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }

    // The shared UI. `npm run build` in ui/ writes it.
    sourceSets["main"].assets.srcDir(rootProject.file("../ui/dist"))

    lint {
        warningsAsErrors = false
        abortOnError = true
    }
}

val requireUi by tasks.registering {
    val script = rootProject.file("../ui/dist/pocket.js")
    doLast { check(script.isFile) { "Run `npm ci && npm run build` in ui/ first." } }
}
tasks.named("preBuild") { dependsOn(requireUi) }

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    testImplementation("junit:junit:4.13.2")
}

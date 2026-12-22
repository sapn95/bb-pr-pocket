plugins {
    id("com.android.application")
}

// The release workflow passes the version of the tag. The code grows with it:
// 1.2.3 is 1002003.
val appVersion = providers.environmentVariable("POCKET_VERSION").getOrElse("0.1.0")
val appVersionCode = requireNotNull(Regex("""(\d{1,3})\.(\d{1,3})\.(\d{1,3})""").matchEntire(appVersion)) {
    "POCKET_VERSION must look like 1.2.3, with each part below 1000."
}.destructured.let { (major, minor, patch) -> major.toInt() * 1_000_000 + minor.toInt() * 1000 + patch.toInt() }

// The release key comes from the environment and is never written down here.
// Without it, a release build stays unsigned.
val signingVariables = listOf(
    "ANDROID_KEYSTORE_PATH",
    "ANDROID_KEYSTORE_PASSWORD",
    "ANDROID_KEY_ALIAS",
    "ANDROID_KEY_PASSWORD",
)
val signing = signingVariables.associateWith { providers.environmentVariable(it).orNull.orEmpty() }
val hasSigning = signing.values.any { it.isNotEmpty() }
if (hasSigning) {
    val missing = signing.filterValues { it.isEmpty() }.keys
    require(missing.isEmpty()) { "Release signing also needs ${missing.joinToString()}." }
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
        versionCode = appVersionCode
        versionName = appVersion
    }

    signingConfigs {
        if (hasSigning) {
            create("release") {
                storeFile = file(signing.getValue("ANDROID_KEYSTORE_PATH"))
                storePassword = signing.getValue("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = signing.getValue("ANDROID_KEY_ALIAS")
                keyPassword = signing.getValue("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release")
        }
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

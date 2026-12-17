import com.android.build.api.dsl.LibraryExtension
import org.jetbrains.kotlin.compose.compiler.gradle.ComposeCompilerGradlePluginExtension
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.plugin.KotlinPlatformType

plugins {
    kotlin("multiplatform") version "2.1.20"
    kotlin("plugin.serialization") version "2.1.20"
    kotlin("plugin.compose") version "2.1.20" apply false
    id("com.android.library") version "8.9.1" apply false
}

group = "dev.superimg"
version = property("superimg.kotlin.version") as String

val hasAndroidSdk: Boolean = run {
    val envHome = System.getenv("ANDROID_HOME") ?: System.getenv("ANDROID_SDK_ROOT")
    val localProps = file("local.properties")
    (envHome != null && file(envHome).isDirectory) ||
        (localProps.exists() && localProps.readText().contains("sdk.dir"))
}

if (hasAndroidSdk) {
    apply(plugin = "com.android.library")
    apply(plugin = "org.jetbrains.kotlin.plugin.compose")
    extensions.configure<ComposeCompilerGradlePluginExtension> {
        targetKotlinPlatforms.set(setOf(KotlinPlatformType.androidJvm))
    }
}

kotlin {
    jvmToolchain(17)

    jvm {
        compilerOptions {
            jvmTarget.set(JvmTarget.JVM_17)
        }
        testRuns["test"].executionTask.configure {
            useJUnitPlatform()
        }
    }

    if (hasAndroidSdk) {
        androidTarget {
            compilerOptions {
                jvmTarget.set(JvmTarget.JVM_17)
            }
        }
    }

    applyDefaultHierarchyTemplate()

    sourceSets {
        val commonMain by getting {
            dependencies {
                implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.0")
                implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.10.1")
            }
        }

        val commonTest by getting {
            dependencies {
                implementation(kotlin("test"))
                implementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.1")
            }
        }

        val jvmMain by getting {
            kotlin.srcDir("src/jniMain/kotlin")
        }
        if (providers.gradleProperty("preparedFixture").isPresent) {
            val jvmTest by getting {
                kotlin.srcDir("src/preparedTest/kotlin")
            }
        }

        if (hasAndroidSdk) {
            val androidMain by getting {
                kotlin.srcDir("src/jniMain/kotlin")
                dependencies {
                    implementation("androidx.compose.foundation:foundation:1.7.4")
                    implementation("androidx.compose.ui:ui:1.7.4")
                    implementation("androidx.compose.runtime:runtime:1.7.4")
                    implementation("androidx.core:core-ktx:1.13.1")
                }
            }
        }
    }
}

if (hasAndroidSdk) {
    extensions.configure<LibraryExtension> {
        sourceSets.getByName("main").jniLibs.srcDir(layout.buildDirectory.dir("prepared/android"))
        namespace = "dev.superimg"
        compileSdk = 35

        defaultConfig {
            minSdk = 26
            consumerProguardFiles("consumer-rules.pro")
        }

        compileOptions {
            sourceCompatibility = JavaVersion.VERSION_17
            targetCompatibility = JavaVersion.VERSION_17
        }

        buildFeatures {
            compose = true
        }
    }
}

providers.gradleProperty("preparedFixture").orNull?.let { fixture ->
    tasks.named<Test>("jvmTest") {
        val libraries = layout.buildDirectory.dir("prepared/jvm").get().asFile
        inputs.dir(libraries)
        for (name in listOf("pulse", "copy", "card", "layout", "lower", "cover", "transforms")) {
            for (suffix in listOf(".json", ".requests.json", ".node.bin")) {
                inputs.file(file(fixture).resolveSibling(name + suffix))
            }
        }
        systemProperty("java.library.path", libraries.absolutePath)
        systemProperty("preparedFixture", file(fixture).absolutePath)
        providers.gradleProperty("preparedBundle").orNull?.let { bundle ->
            inputs.dir(file(bundle))
            systemProperty("preparedBundle", file(bundle).absolutePath)
        }
    }
}

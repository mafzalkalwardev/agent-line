import com.android.build.api.dsl.ApplicationExtension
import com.android.build.api.dsl.LibraryExtension
import com.android.build.api.dsl.Lint

plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.android.lint) apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.kotlin.compose) apply false
}

subprojects {
    plugins.withId("com.android.application") {
        extensions.configure<ApplicationExtension>("android") {
            lint {
                abortOnError = true
                checkReleaseBuilds = true
                checkDependencies = true
                checkOnly.add("NewApi")
                fatal.add("NewApi")
            }
        }
    }
    plugins.withId("com.android.library") {
        extensions.configure<LibraryExtension>("android") {
            lint {
                abortOnError = true
                checkReleaseBuilds = true
                checkDependencies = true
                checkOnly.add("NewApi")
                fatal.add("NewApi")
            }
        }
    }
    plugins.withId("com.android.lint") {
        extensions.configure<Lint>("lint") {
            abortOnError = true
            checkOnly.add("NewApi")
            fatal.add("NewApi")
        }
    }
}

plugins {
    id("com.android.application")
}

android {
    namespace = "tr.edu.tedu.guide.collector"
    compileSdk = 36

    defaultConfig {
        applicationId = "tr.edu.tedu.guide.collector"
        minSdk = 29 // Android 10: files go to Downloads through MediaStore, no storage permission
        targetSdk = 36
        versionCode = 1
        versionName = "0.1"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // No app libraries on purpose: the collector must stay small and easy to review.
    testImplementation("junit:junit:4.13.2")
}

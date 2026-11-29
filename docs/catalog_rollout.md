# VELORA catalog review and rollout

## Catalog and migration

The dataset in [products.json](../tools/catalog/products.json) contains 30 active USD products and exactly five each in Dresses, Jackets, Shoes, Bags, Tops and Pants. Each document uses the agreed nine product fields. Its ID is the Firestore document ID and is excluded from the document body. The Flutter app still reads the catalog from Firestore.

The [image inventory](product_images.md) maps each product to its bundled studio image. Ship these assets in the app build used for the demonstration. An older build without them shows the image fallback.

The approved live seed created 29 products and migrated `products/demo_dress_001` in one transaction. The [migration precondition](../tools/catalog/demo-dress-migration.json) records its original public fields and update time. The migration retained the ID, product details, USD 64.50 price, Rose color, stock of 11 and active status.

| Original field | Current field |
| --- | --- |
| `size: ["S,M"]` | `sizes: ["S", "M"]` |
| `imagePaths: ["assets/images/products/dresses/rose-midi-dress.png"]` | `imageUrls: ["assets/images/products/demo_dress_001.jpg"]` |

The new reference points to the independent VELORA image included in this change. The obsolete singular size and image fields are removed as part of the same document write. The product itself is retained. A changed update time, changed product data, missing live dress or unlisted record stops the plan before a write. No new dress document is created under a second ID.

## Firestore rules reconciliation

| Area | Committed baseline | Previous published rules | Current published rules |
| --- | --- | --- | --- |
| Products | Public reads, client writes denied | Same | Same |
| Profiles | Owner access, Auth email and server creation time, only name and phone editable | Same | Same |
| Favorites | Owner access, matching product ID and timestamp type | Same | Requires the server write timestamp |
| Cart | Owner access, exact field types, positive integer quantity | Also checks active product, positive price and stock per line on creation or increase. Decreases and deletes remain available | Also checks selected size and color, retains an existing line's variant identity and requires the server write timestamp. Stale lines can still be reduced or deleted |
| Orders | Owner reads and creates, immutable after creation, typed timestamp | Requires server creation timestamp | Same as owner-supplied rules |

The final rules were tested in the Firestore emulator, deployed to the default database, and verified against the published source through the Firebase Rules API. All 30 active products remained publicly readable after deployment.

Firestore Security Rules govern Flutter client requests. Google Cloud IAM and Application Default Credentials govern administrative seed access. The ordinary application user has no product write access. The seed authorizes only the explicitly selected live project or a loopback emulator using the demo project.

At checkout Flutter re-reads the reviewed cart lines and canonical prices in the order transaction, checks total stock across the selected variants and clears only purchased lines after the order write succeeds. Unavailable variants remain in the cart for removal. The rules do not independently verify item content and prices, force a cart-clearing transaction or reserve inventory. A real store needs trusted server-side pricing, inventory reservation and payment handling.

## Reproduce the emulator checks

Run these commands from the repository root. Install Java 21, Firebase CLI and Node 22 or later first.

```sh
npm ci --prefix tools/catalog
node tools/catalog/seed.mjs --validate-only
firebase emulators:start --config firebase.emulator.json --project demo-velora --only auth,firestore
```

In a second terminal, run this once against a fresh emulator. It inserts a legacy dress fixture before testing the seed and leaves all 30 catalog products ready for the UI test.

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tools/catalog/emulator_test.mjs
```

The browser and Android journey uses a disposable Flutter workspace configured for `demo-velora`. The test checks the Dart and native Firebase project IDs before using Auth or Firestore. Prepare the workspace with the commands below.

```sh
velora_demo_dir=$(mktemp -d)
rsync -a --exclude=.git --exclude=.dart_tool --exclude=build --exclude=.gradle \
  --exclude=.kotlin --exclude=node_modules --exclude=.flutter-plugins-dependencies \
  ./ "$velora_demo_dir/"
cd "$velora_demo_dir"

python3 - <<'PY'
import json
from pathlib import Path

api_key = 'ADemoProjectApiKey000000000000000000000'
package = 'com.example.velora.catalogdemo'
android = {
    'project_info': {'project_number': '1', 'project_id': 'demo-velora'},
    'client': [{
        'client_info': {
            'mobilesdk_app_id': '1:1:android:1',
            'android_client_info': {'package_name': package},
        },
        'api_key': [{'current_key': api_key}],
    }],
    'configuration_version': '1',
}
Path('android/app/google-services.json').write_text(json.dumps(android))
gradle = Path('android/app/build.gradle.kts')
gradle.write_text(gradle.read_text().replace(
    'applicationId = "com.example.velora"', f'applicationId = "{package}"',
))
Path('lib/firebase_options.dart').write_text(f"""import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';

abstract final class DefaultFirebaseOptions {{
  static FirebaseOptions get currentPlatform => FirebaseOptions(
    apiKey: '{api_key}',
    appId: kIsWeb ? '1:1:web:1' : '1:1:android:1',
    messagingSenderId: '1',
    projectId: 'demo-velora',
  );
}}
""")
PY

python3 - <<'PY'
from pathlib import Path

manifest = Path('android/app/src/debug/AndroidManifest.xml')
text = manifest.read_text()
manifest.write_text(text.replace(
    '</manifest>',
    '    <application android:usesCleartextTraffic="true"/>\n</manifest>',
))
PY

flutter pub get
```

Start a ChromeDriver matching Chrome on port 4444 and run the test. The Android target assumes the Pixel 7 emulator is listed as `emulator-5554` by `flutter devices`.

```sh
flutter drive --driver=test_driver/integration_test.dart \
  --target=integration_test/shopping_journey_test.dart -d web-server \
  --browser-name=chrome --headless --driver-port=4444 --web-port=7357

flutter test integration_test/shopping_journey_test.dart -d emulator-5554
```

## Verify the live catalog

Use Application Default Credentials from an authorized Google account. Run from the repository root.

```sh
npm ci --prefix tools/catalog
gcloud auth application-default login
unset FIRESTORE_EMULATOR_HOST
node tools/catalog/seed.mjs --validate-only
node tools/catalog/seed.mjs --project velora-fashion-store-a181a
```

The live dry-run should report 30 unchanged records, no creates and no migrations. The seed operates only on `products` in the default database and dry-run is its default.

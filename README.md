# VELORA

VELORA is a Flutter fashion store built for a university mobile application project. The Android and web app uses Firebase Authentication for email/password accounts and Cloud Firestore for products, profiles, wishlists, carts, and order history.

## Features

- Home and Shop with 30 live products across Dresses, Jackets, Shoes, Bags, Tops, and Pants
- Search, category filters, product images and details, and size and color selection
- Persistent wishlist, cart quantities and totals, checkout, and order history
- Registration, input validation, login, logout, and a user profile

Checkout is an academic demonstration. It stores an order and clears its purchased cart lines in one transaction. The app calculates prices on the client and has no real payment processing or inventory reservation.

## Team

| Member | Original responsibility |
| --- | --- |
| Mohamed Hassan | Core setup, theme, shared widgets, navigation, Firebase setup, security, and integration |
| Miran | Registration, login, logout, validation, and profiles |
| Safy | Product catalog, categories, search, filters, and details |
| Mohamed Adel | Wishlist, cart, quantities, and cart totals |
| Malak | Checkout, order placement, and order history |

## Structure and design

- `lib/main.dart` starts the app. `lib/app/bootstrap.dart` initializes Firebase, and `lib/app/app.dart` configures the app and authentication entry point.
- `lib/core/` holds navigation and the centralized Soft Pink color scheme, typography, spacing, and component theme.
- `lib/shared/shared.dart` exports reusable fields, buttons, product images, and loading and error states.
- `lib/features/` groups screens, models, and data access by feature.
- `tools/catalog/` holds the product dataset and seed and verification tools.

The configured Firebase project is `velora-fashion-store-a181a`, using the `(default)` database. Products are publicly readable and client writes are denied. Account data is owner-scoped. Catalog records come from Firestore, and their `imageUrls` fields point to bundled, original studio-style assets. [Firestore schema](docs/firestore_schema.md) · [Integration contract](docs/integration_contract.md) · [Catalog images](docs/product_images.md)

## Run locally

Install Flutter with Dart 3.13.4 or later in the 3.x series. For Android, install the Android SDK and start an emulator or attach a device.

```sh
flutter pub get
flutter devices
flutter run -d chrome
flutter run -d emulator-5554
```

Use the device ID reported by `flutter devices` if it differs. The checked-in app configuration connects to the live Firebase project.

## Tests

```sh
flutter analyze --no-fatal-infos
flutter test
```

The [catalog rollout guide](docs/catalog_rollout.md) explains how to run the Firebase Auth and Firestore emulators, exercise security rules, validate the dataset, and run the shopping integration test in an isolated demo project.

The final validation passed all 24 Flutter unit and widget tests. The analyzer reported zero errors and warnings, with informational Material import deprecation notices. The Firebase emulator checks passed. The same application source built successfully for web and Pixel 7 and was used for live catalog verification. The Android live acceptance run verified account setup, wishlist and cart persistence, one demo order, order history and details, and account isolation.

## Screenshots

| Chrome Shop | Android product details |
| --- | --- |
| <img src="docs/screenshots/chrome-shop.png" width="640" alt="VELORA Shop in Chrome filtered to Shoes"> | <img src="docs/screenshots/android-product-details.png" width="220" alt="VELORA product details on Android with size and color selected"> |

These screenshots show the live catalog.

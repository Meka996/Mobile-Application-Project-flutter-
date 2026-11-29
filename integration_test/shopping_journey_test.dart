import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:velora/app/app.dart';
import 'package:velora/features/orders/services/cart_reader.dart';
import 'package:velora/features/orders/services/order_repository.dart';
import 'package:velora/features/orders/widgets/order_card.dart';
import 'package:velora/features/wishlist_cart/services/cart_repository.dart';
import 'package:velora/features/wishlist_cart/services/wishlist_cart_errors.dart';
import 'package:velora/firebase_options.dart';
import 'package:velora/shared/shared.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('register, shop, checkout, view the order and sign back in', (
    tester,
  ) async {
    const project = 'demo-velora';
    final options = DefaultFirebaseOptions.currentPlatform;
    // The disposable build must point to the same demo project on Dart and
    // Android before either Firebase instance is used.
    expect(options.projectId, project);
    final app = await Firebase.initializeApp(options: options);
    expect(app.options.projectId, project);
    final auth = FirebaseAuth.instance;
    final db = FirebaseFirestore.instance;
    final host = kIsWeb ? '127.0.0.1' : '10.0.2.2';
    await auth.useAuthEmulator(host, 9099, automaticHostMapping: false);
    db.useFirestoreEmulator(host, 8080, automaticHostMapping: false);
    await auth.signOut();

    final email =
        'shopper-${DateTime.now().microsecondsSinceEpoch}@example.test';
    const password = 'local-demo-password';
    await tester.pumpWidget(const VeloraApp());
    await _tap(tester, find.text('Create an account'));
    await _fill(tester, 'Full Name', 'Velora Student');
    await _fill(tester, 'Email Address', email);
    await _fill(tester, 'Password', password);
    await _fill(tester, 'Confirm Password', password);
    await _tap(
      tester,
      find.widgetWithText(ElevatedButton, 'Sign Up'),
      scroll: true,
    );
    await _until(tester, find.text('Featured Products'));

    final uid = auth.currentUser!.uid;
    final user = db.collection('users').doc(uid);
    expect((await user.get()).data()!['name'], 'Velora Student');

    await _tap(tester, find.text('Shop'));
    await _tap(tester, find.widgetWithText(ChoiceChip, 'Dresses'));
    final search = find.byType(TextField).first;
    await tester.enterText(search, 'Rose Midi');
    await _tap(tester, find.text('Rose Midi Dress'));
    await _tap(
      tester,
      find.byWidgetPredicate(
        (widget) =>
            widget is IconButton &&
            widget.tooltip == 'Add to wishlist' &&
            widget.onPressed != null,
        description: 'enabled Add to wishlist button',
      ),
    );
    await _until(tester, find.byTooltip('Remove from wishlist'));
    expect(
      (await user.collection('favorites').doc('demo_dress_001').get()).exists,
      isTrue,
    );

    for (final selection in ['S', 'Rose']) {
      await _tap(
        tester,
        find.widgetWithText(ChoiceChip, selection),
        scroll: true,
      );
    }
    await expectLater(
      CartRepository().addToCart(
        productId: 'demo_dress_001',
        size: 'XL',
        color: 'Rose',
      ),
      throwsA(isA<ProductUnavailableException>()),
    );
    await _tap(tester, find.text('Add to Cart'), scroll: true);
    await _until(tester, find.text('Added to your cart.'));
    await _tap(tester, find.byTooltip('Cart'));
    await _tap(tester, find.byTooltip('Increase quantity'));
    await _until(tester, find.text('2'));
    final cart = user.collection('cart');
    final line = (await cart.get()).docs.single;
    expect(line.data()['quantity'], 2);
    await _tap(tester, find.byTooltip('Decrease quantity'));
    await _until(tester, find.text('1'));
    final review = await CartReader().readCart();
    expect(review.items.single.quantity, 1);
    expect(review.totalCents, 7965);

    await _check(
      'edit quantity after review',
      () => CartRepository().increment(line.id),
    );
    await expectLater(
      OrderRepository().placeOrder(review),
      throwsA(isA<CartChangedException>()),
    );
    expect((await user.collection('orders').get()).docs, isEmpty);
    await _check(
      'restore quantity after stale order',
      () => CartRepository().decrement(line.id),
    );

    await _tap(tester, find.byTooltip('Remove item').first);
    await _until(tester, find.text('Your bag is empty'));
    await db.waitForPendingWrites();
    expect(
      (await cart.get(const GetOptions(source: Source.server))).docs,
      isEmpty,
    );
    await _check(
      'add the product again after removal',
      () => CartRepository().addToCart(
        productId: 'demo_dress_001',
        size: 'S',
        color: 'Rose',
      ),
    );
    await _tap(tester, find.text('Checkout'));
    await _until(tester, find.text(r'$79.65'));
    await _tap(tester, find.text('Place Order'), scroll: true);
    await _until(tester, find.text('Order Placed!'));

    final order = (await user.collection('orders').get()).docs.single.data();
    expect(order['total'], 79.65);
    expect(order['status'], 'placed');
    expect(order['createdAt'], isA<Timestamp>());
    expect((await cart.get()).docs, isEmpty);
    expect(
      (await db.collection('products').doc('demo_dress_001').get())
          .data()!['stock'],
      11,
    );

    await _tap(tester, find.text('View My Orders'));
    await _tap(tester, find.byType(OrderCard));
    await _until(tester, find.text('Order total'));
    await _tap(tester, find.byTooltip('Back').first);
    await tester.pumpAndSettle();
    await _tap(tester, find.byTooltip('Back').first);
    await tester.pumpAndSettle();

    await _tap(tester, find.text('Wishlist'));
    await _until(tester, find.text('Rose Midi Dress'));
    await _tap(tester, find.byTooltip('Remove from wishlist'));
    await _until(tester, find.text('No favorites yet'));
    expect((await user.collection('favorites').get()).docs, isEmpty);

    await _tap(tester, find.text('Profile'));
    await _until(tester, find.text('My Account'));
    expect(find.text('Velora Student'), findsOneWidget);
    await _tap(tester, find.byTooltip('Logout'));
    await _until(tester, find.text('Welcome Back to VELORA'));
    await _fill(tester, 'Email Address', email);
    await _fill(tester, 'Password', password);
    await _tap(
      tester,
      find.widgetWithText(ElevatedButton, 'Login'),
      scroll: true,
    );
    await _until(tester, find.text('Featured Products'));
    expect(auth.currentUser!.uid, uid);
  });
}

Future<void> _until(WidgetTester tester, Finder finder) async {
  for (var attempt = 0; attempt < 100; attempt++) {
    if (finder.evaluate().isNotEmpty) return;
    await tester.pump(const Duration(milliseconds: 100));
  }
  expect(finder, findsWidgets);
}

Future<void> _tap(
  WidgetTester tester,
  Finder finder, {
  bool scroll = false,
}) async {
  if (scroll && finder.evaluate().isEmpty) {
    await tester.scrollUntilVisible(
      finder,
      160,
      scrollable: find.byType(Scrollable).first,
    );
  }
  await _until(tester, finder);
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pump();
}

Future<void> _fill(WidgetTester tester, String hint, String value) async {
  final field = find.byWidgetPredicate(
    (widget) => widget is VeloraTextField && widget.hint == hint,
  );
  if (field.evaluate().isEmpty) {
    await tester.scrollUntilVisible(
      field,
      160,
      scrollable: find.byType(Scrollable).first,
    );
  }
  await tester.ensureVisible(field);
  await tester.enterText(
    find.descendant(of: field, matching: find.byType(TextFormField)),
    value,
  );
  FocusManager.instance.primaryFocus?.unfocus();
  await tester.pumpAndSettle();
}

Future<void> _check(String action, Future<void> Function() run) async {
  try {
    await run();
  } catch (error) {
    fail('$action failed. $error');
  }
}

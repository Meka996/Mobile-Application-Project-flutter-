import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velora/features/catalog/models/product.dart';
import 'package:velora/shared/shared.dart';

void main() {
  test(
    'all catalog records parse and contain decodable portrait assets',
    () async {
      final records = jsonDecode(
        await File('tools/catalog/products.json').readAsString(),
      ) as List<dynamic>;
      final counts = <String, int>{};
      final ids = <String>{};

      for (final record in records.cast<Map<String, dynamic>>()) {
        final data = Map<String, dynamic>.of(record);
        final id = data.remove('id') as String;
        final product = Product.fromMap(id, data);
        expect(ids.add(product.id), isTrue);
        expect(product.name, isNotEmpty);
        expect(product.description, isNotEmpty);
        expect(product.isActive, isTrue);
        expect(product.sizes, isNotEmpty);
        expect(product.colors, isNotEmpty);
        expect(product.stock, greaterThan(0));
        expect(product.price, greaterThan(0));
        counts.update(
          product.category,
          (count) => count + 1,
          ifAbsent: () => 1,
        );
        final asset = await rootBundle.load(product.imageUrls.single);
        expect(asset.lengthInBytes, lessThan(100 * 1024));
        final codec = await ui.instantiateImageCodec(
          asset.buffer.asUint8List(),
        );
        final frame = await codec.getNextFrame();
        expect(frame.image.width, 512);
        expect(frame.image.height, 640);
        frame.image.dispose();
        codec.dispose();
      }

      expect(ids.length, 30);
      expect(counts, {
        'Dresses': 5,
        'Jackets': 5,
        'Shoes': 5,
        'Bags': 5,
        'Tops': 5,
        'Pants': 5,
      });
    },
  );

  testWidgets(
    'bundled and HTTPS references use their corresponding providers',
    (tester) async {
      for (final entry in {
        'assets/images/products/demo_dress_001.jpg': isA<AssetImage>(),
        'https://example.com/coat.jpg': isA<NetworkImage>(),
      }.entries) {
        await tester.pumpWidget(
          MaterialApp(home: ProductImage(url: entry.key)),
        );
        expect(tester.widget<Image>(find.byType(Image)).image, entry.value);
        await tester.pumpAndSettle();
      }
    },
  );

  testWidgets('invalid, missing and failed refs show the placeholder', (
    tester,
  ) async {
    for (final url in [
      null,
      'http://example.com/coat.jpg',
      'assets/images/products/../outside.jpg',
      'assets/images/products/missing.jpg',
    ]) {
      await tester.pumpWidget(MaterialApp(home: ProductImage(url: url)));
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.image_not_supported_outlined), findsOneWidget);
    }
  });
}

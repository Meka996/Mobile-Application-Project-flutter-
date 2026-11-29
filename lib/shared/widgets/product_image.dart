import 'package:flutter/material.dart';

import '../../core/theme/app_layout.dart';

/// Rounded product photo with loading and error fallbacks.
class ProductImage extends StatelessWidget {
  const ProductImage({
    super.key,
    required this.url,
    this.width,
    this.height,
    this.radius = AppLayout.radius,
    this.fit = BoxFit.cover,
    this.semanticLabel,
  });

  static final _assetPath = RegExp(
    r'^assets/images/products/[a-z0-9_-]+\.(jpg|jpeg|png|webp)$',
  );

  final String? url;
  final double? width;
  final double? height;
  final double radius;
  final BoxFit fit;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final image = _provider(url);

    final placeholder = Container(
      width: width,
      height: height,
      color: scheme.secondaryContainer,
      alignment: Alignment.center,
      child: Icon(
        Icons.image_not_supported_outlined,
        color: scheme.onSecondaryContainer,
      ),
    );

    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: image == null
          ? placeholder
          : Image(
              image: image,
              width: width,
              height: height,
              fit: fit,
              semanticLabel: semanticLabel,
              excludeFromSemantics: semanticLabel == null,
              frameBuilder: (context, child, frame, loadedSynchronously) =>
                  loadedSynchronously || frame != null ? child : placeholder,
              errorBuilder: (context, error, stack) => placeholder,
            ),
    );
  }

  ImageProvider? _provider(String? source) {
    if (source == null) return null;
    if (_assetPath.hasMatch(source)) {
      return AssetImage(source);
    }
    final uri = Uri.tryParse(source);
    if (uri != null &&
        uri.scheme == 'https' &&
        uri.host.isNotEmpty &&
        uri.userInfo.isEmpty) {
      return NetworkImage(source);
    }
    return null;
  }
}

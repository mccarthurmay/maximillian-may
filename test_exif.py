#!/usr/bin/env python3
"""
Test script: check what camera/EXIF metadata is available from Cloudinary.

Usage:
    python test_exif.py              # Test first 5 images from each folder
    python test_exif.py portfolio 10 # Test first 10 images from portfolio
"""

import json
import os
import sys
import requests
from io import BytesIO
from PIL import Image
from PIL.ExifTags import TAGS

import cloudinary
import cloudinary.api

# ============================================================================
# Load config
# ============================================================================

def load_config():
    with open('.cloudinary-config', 'r') as f:
        return json.load(f)

cfg = load_config()
cloudinary.config(cloud_name=cfg['cloud_name'], api_key=cfg['api_key'], api_secret=cfg['api_secret'])

# ============================================================================
# Helpers
# ============================================================================

EXIF_FIELDS_OF_INTEREST = {
    "Make", "Model", "LensModel", "FocalLength", "FNumber",
    "ExposureTime", "ISOSpeedRatings", "DateTimeOriginal",
    "GPSLatitude", "GPSLongitude",
}

def test_folder(folder_name, limit=5):
    print(f"\n{'='*60}")
    print(f"Testing folder: '{folder_name}' (first {limit} images)")
    print('='*60)

    try:
        result = cloudinary.api.resources_by_asset_folder(
            folder_name,
            max_results=limit,
            context=True,
            image_metadata=True
        )
    except Exception as e:
        print(f"  Error fetching from Cloudinary: {e}")
        return

    resources = result.get("resources", [])
    if not resources:
        print("  No images found.")
        return

    for r in resources:
        pid = r["public_id"]
        url = r["secure_url"]
        cloudinary_meta = r.get("image_metadata", {})

        print(f"\n--- {pid} ---")

        # --- Cloudinary image_metadata (server-side EXIF) ---
        print("  Cloudinary image_metadata:")
        relevant = {k: v for k, v in cloudinary_meta.items() if k in EXIF_FIELDS_OF_INTEREST}
        all_meta = cloudinary_meta
        if relevant:
            for k, v in relevant.items():
                print(f"    {k}: {v}")
        else:
            print("    (none of the target fields found)")

        # Show all available keys for reference
        if all_meta:
            other_keys = [k for k in all_meta if k not in EXIF_FIELDS_OF_INTEREST]
            if other_keys:
                print(f"    Other available keys: {', '.join(sorted(other_keys))}")

        # --- PIL EXIF from downloaded image ---
        print("  PIL EXIF (from downloaded image):")
        try:
            resp = requests.get(url, timeout=10)
            img = Image.open(BytesIO(resp.content))
            exif_raw = img._getexif()
            if exif_raw:
                pil_meta = {TAGS.get(tag_id, tag_id): val for tag_id, val in exif_raw.items()}
                relevant_pil = {k: v for k, v in pil_meta.items() if k in EXIF_FIELDS_OF_INTEREST}
                if relevant_pil:
                    for k, v in relevant_pil.items():
                        print(f"    {k}: {v}")
                else:
                    print("    (none of the target fields found in PIL EXIF)")
                all_pil_keys = list(pil_meta.keys())
                other_pil = [k for k in all_pil_keys if k not in EXIF_FIELDS_OF_INTEREST]
                if other_pil:
                    print(f"    Other PIL EXIF keys: {', '.join(str(k) for k in sorted(other_pil)[:20])}")
            else:
                print("    (no EXIF data in image)")
        except Exception as e:
            print(f"    Error reading PIL EXIF: {e}")

if __name__ == "__main__":
    args = sys.argv[1:]
    folder_arg = args[0] if args else None
    limit_arg = int(args[1]) if len(args) > 1 else 5

    if folder_arg:
        test_folder(folder_arg, limit_arg)
    else:
        for folder in ["portfolio", "rugby"]:
            test_folder(folder, limit_arg)

    print("\n" + "="*60)
    print("Done. Review above to see what metadata is available.")
    print("="*60)

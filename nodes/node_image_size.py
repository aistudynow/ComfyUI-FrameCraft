"""Image Size ◈ — measure image batch dimensions."""

from __future__ import annotations


class FrameCraftImageSize:
    CATEGORY = "◈ FrameCraft/Image"
    DESCRIPTION = (
        "Reads an image batch's width, height, longest edge, shortest edge, "
        "and batch count as INTs. Displays the live dimensions right on the node after a run."
    )
    SEARCH_ALIASES = ["image size", "dimensions", "width height", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"image": ("IMAGE", {"tooltip": "BHWC image or frame batch to measure."})}}

    RETURN_TYPES = ("INT", "INT", "INT", "INT", "INT")
    RETURN_NAMES = ("width", "height", "longest_edge", "shortest_edge", "count")
    OUTPUT_TOOLTIPS = ("Width in pixels.", "Height in pixels.", "Larger edge.", "Smaller edge.", "Number of images/frames in batch.")
    FUNCTION = "measure"

    def measure(self, image):
        if getattr(image, "ndim", 0) != 4:
            raise ValueError("Image Size expected a BHWC IMAGE batch.")
        h, w, b = int(image.shape[1]), int(image.shape[2]), int(image.shape[0])
        sizes = (w, h, max(w, h), min(w, h), b)
        return {"ui": {"fc_size": list(sizes)}, "result": sizes}


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_ImageSize": FrameCraftImageSize}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_ImageSize": "Image Size ◈"}

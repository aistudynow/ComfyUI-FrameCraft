"""Image Toolbox ◈ — auto gutter sheet splitting and anchored cutout slicing."""

from __future__ import annotations

SPLIT_SHEET = "split sheet at gaps"
CUT_PIECE = "cut a piece"
TOOLBOX_JOBS = (SPLIT_SHEET, CUT_PIECE)
TOOLBOX_POSITIONS = (
    "top left",
    "top",
    "top right",
    "left",
    "center",
    "right",
    "bottom left",
    "bottom",
    "bottom right",
)
MAX_SIDE = 16384


def backdrop_color(image):
    """Estimate sheet backdrop color from image border median."""
    import torch

    h, w, ch = image.shape
    strip = max(1, min(8, h // 4, w // 4))
    border = torch.cat([
        image[:strip].reshape(-1, ch),
        image[-strip:].reshape(-1, ch),
        image[:, :strip].reshape(-1, ch),
        image[:, -strip:].reshape(-1, ch),
    ])
    return border.median(dim=0).values


def cut_columns(image, pieces: int) -> list[int]:
    """Find cleanest gutter columns dividing an HWC sheet into ``pieces`` panels."""
    import torch

    w = int(image.shape[1])
    pieces = max(1, min(int(pieces), w))
    if pieces == 1:
        return [0, w]
    bg = backdrop_color(image)
    content = ((image - bg).abs().amax(dim=-1) > 0.1).sum(dim=0)
    share = w / pieces
    reach = int(share * 0.4)
    cuts = [0]
    for i in range(1, pieces):
        center = round(i * share)
        lo = max(cuts[-1] + 1, center - reach)
        hi = min(w - (pieces - i), center + reach + 1)
        if hi <= lo:
            cuts.append(min(max(center, cuts[-1] + 1), w - (pieces - i)))
            continue
        win = content[lo:hi]
        clean = torch.nonzero(win == win.min()).flatten()
        breaks = torch.nonzero(clean[1:] - clean[:-1] > 1).flatten() + 1
        runs = torch.tensor_split(clean, breaks.tolist())
        best = max(runs, key=lambda r: (len(r), -abs(int(r.float().mean()) + lo - center)))
        cuts.append(lo + int(round(float(best.float().mean()))))
    cuts.append(w)
    return cuts


def split_sheet(images, pieces: int):
    """Split each BHWC sheet image along cleanest vertical gutters into uniform panels."""
    import torch

    if getattr(images, "ndim", 0) != 4:
        raise ValueError("Image Toolbox expected a BHWC IMAGE batch.")
    pieces = int(pieces)
    if pieces < 1:
        raise ValueError("Image Toolbox requires pieces >= 1.")
    if pieces == 1:
        return images
    cut_sets = [cut_columns(im, pieces) for im in images]
    bgs = [backdrop_color(im) for im in images]
    widest = max(b - a for cuts in cut_sets for a, b in zip(cuts, cuts[1:]))
    out = []
    for im, cuts, bg in zip(images, cut_sets, bgs):
        h = int(im.shape[0])
        spans = list(zip(cuts, cuts[1:]))
        for idx, (s, e) in enumerate(spans):
            span = e - s
            canvas = bg.to(im.dtype).expand(h, widest, im.shape[-1]).clone()
            offset = 0 if idx == 0 else ((widest - span) if idx == len(spans) - 1 else (widest - span) // 2)
            canvas[:, offset : offset + span] = im[:, s:e]
            out.append(canvas)
    return torch.stack(out)


def compute_piece_box(
    height: int,
    width: int,
    piece_width: int,
    piece_height: int,
    position: str = "top left",
    move_right: int = 0,
    move_down: int = 0,
) -> tuple[int, int, int, int]:
    """Compute bounded (top, left, bottom, right) slice coordinates."""
    if position not in TOOLBOX_POSITIONS:
        raise ValueError(f"Unknown toolbox anchor position: {position!r}.")
    pw = width if piece_width <= 0 else min(int(piece_width), width)
    ph = height if piece_height <= 0 else min(int(piece_height), height)
    left = 0 if "left" in position else (width - pw if "right" in position else (width - pw) // 2)
    top = 0 if position.startswith("top") else (height - ph if position.startswith("bottom") else (height - ph) // 2)
    left = max(0, min(width - pw, left + int(move_right)))
    top = max(0, min(height - ph, top + int(move_down)))
    return top, left, top + ph, left + pw


def cut_piece(images, width: int, height: int, position: str = "top left", move_right: int = 0, move_down: int = 0):
    """Slice a piece out of a BHWC batch and return (piece, remainder)."""
    if getattr(images, "ndim", 0) != 4:
        raise ValueError("Image Toolbox expected a BHWC IMAGE batch.")
    h, w = int(images.shape[1]), int(images.shape[2])
    top, left, bottom, right = compute_piece_box(h, w, width, height, position, move_right, move_down)
    piece = images[:, top:bottom, left:right].clone()
    full_h = top == 0 and bottom == h
    full_w = left == 0 and right == w
    if full_h and not full_w:
        if left == 0:
            return piece, images[:, :, right:].clone()
        if right == w:
            return piece, images[:, :, :left].clone()
    if full_w and not full_h:
        if top == 0:
            return piece, images[:, bottom:].clone()
        if bottom == h:
            return piece, images[:, :top].clone()
    rest = images.clone()
    for i in range(rest.shape[0]):
        rest[i, top:bottom, left:right] = backdrop_color(images[i])
    return piece, rest


class FrameCraftImageToolbox:
    CATEGORY = "◈ FrameCraft/Image"
    DESCRIPTION = (
        "Quick sheet and cutout utility: split side-by-side multi-view sheets cleanly along blank gutters "
        "into a uniform batch, or slice an anchored region while returning the clean remainder."
    )
    SEARCH_ALIASES = ["image toolbox", "split sheet", "character sheet", "cut piece", "slice image", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Input BHWC image or batch."}),
                "job": (list(TOOLBOX_JOBS), {"default": SPLIT_SHEET, "tooltip": "Operation to perform."}),
                "pieces": ("INT", {"default": 4, "min": 1, "max": 16, "step": 1, "tooltip": "Number of panels across sheet width."}),
            },
            "optional": {
                "width": ("INT", {"default": 512, "min": 0, "max": MAX_SIDE, "step": 1, "tooltip": "Cut piece width (0 = full width)."}),
                "height": ("INT", {"default": 512, "min": 0, "max": MAX_SIDE, "step": 1, "tooltip": "Cut piece height (0 = full height)."}),
                "position": (list(TOOLBOX_POSITIONS), {"default": "top left", "tooltip": "Cut piece anchor."}),
                "move_right": ("INT", {"default": 0, "min": -MAX_SIDE, "max": MAX_SIDE, "step": 1, "tooltip": "Horizontal offset from anchor."}),
                "move_down": ("INT", {"default": 0, "min": -MAX_SIDE, "max": MAX_SIDE, "step": 1, "tooltip": "Vertical offset from anchor."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "IMAGE")
    RETURN_NAMES = ("images", "rest")
    OUTPUT_TOOLTIPS = ("Split batch or extracted piece.", "Cutout remainder or passthrough.")
    FUNCTION = "run"

    def run(self, image, job: str, pieces: int, width: int = 512, height: int = 512, position: str = "top left", move_right: int = 0, move_down: int = 0):
        if job == SPLIT_SHEET:
            return (split_sheet(image, pieces), image)
        if job == CUT_PIECE:
            return cut_piece(image, width, height, position, move_right, move_down)
        raise ValueError(f"Unknown Image Toolbox job: {job!r}.")


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_ImageToolbox": FrameCraftImageToolbox}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_ImageToolbox": "Image Toolbox ◈"}

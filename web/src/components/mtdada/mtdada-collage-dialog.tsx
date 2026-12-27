import { Button, InputNumber, Segmented, Slider } from "antd";
import { GripVertical, ListRestart, Scan, Shuffle } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";

import { AppModal } from "@/components/ui/product/app-modal";
import {
    COLLAGE_ASPECT_RATIOS,
    COLLAGE_LAYOUTS,
    COLLAGE_MAX_GAP,
    COLLAGE_MAX_IMAGES,
    COLLAGE_MAX_PADDING,
    COLLAGE_MAX_RADIUS,
    clampCollageOffset,
    collageTemplateRects,
    createCollageSlot,
    drawMtdadaCollage,
    isStitchLayout,
    orderCollageLayouts,
    planMtdadaCollage,
    reconcileCollageSlots,
    zoomCollageSlot,
    type MtdadaCollageConfig,
    type MtdadaCollageImage,
    type MtdadaCollageSlot,
    type CollageAspectRatio,
    type CollageLayoutId,
} from "@/lib/mtdada/mtdada-collage";
import type { ImageCropRect, PixelSize } from "@/lib/mtdada/image-operation-plan";
import { loadRasterImage } from "@/lib/image-raster";
import { resolveProcessableImageSource } from "@/services/mtdada-raster-source";
import type { MtdadaNodeData } from "@/types/mtdada";

import "./mtdada-collage-dialog.css";

const BACKGROUNDS = [
    { label: "white", color: "#FFFFFF" },
    { label: "transparent", color: "transparent" },
    { label: "warmWhite", color: "#F4EFE4" },
    { label: "charcoal", color: "#30343B" },
    { label: "navy", color: "#182236" },
    { label: "black", color: "#050505" },
] as const;
const THUMBNAIL_SIZE = { width: 66, height: 40 };
const NO_IMAGES: ReadonlyMap<string, MtdadaCollageImage> = new Map();

type MtdadaCollageDialogProps = {
    config: MtdadaCollageConfig;
    sources: MtdadaNodeData[];
    canSave: boolean;
    onChange: (config: MtdadaCollageConfig) => void;
    onClose: () => void;
    onSave: (config: MtdadaCollageConfig, blob: Blob, size: PixelSize) => Promise<void>;
};

type SlotDrag = {
    index: number;
    pointerId: number;
    x: number;
    y: number;
    width: number;
    height: number;
    offsetX: number;
    offsetY: number;
};

type SlotSwap = {
    source: number;
    target?: number;
    dragging: boolean;
};

function rectStyle(rect: ImageCropRect, size: PixelSize) {
    return {
        left: `${(rect.x / size.width) * 100}%`,
        top: `${(rect.y / size.height) * 100}%`,
        width: `${(rect.width / size.width) * 100}%`,
        height: `${(rect.height / size.height) * 100}%`,
    };
}

function CollageAspectIcon({ aspectRatio }: { aspectRatio: CollageAspectRatio }) {
    const size = 26;
    if (aspectRatio === "auto") return <Scan size={size} strokeWidth={1.7} aria-hidden />;
    const [width, height] = aspectRatio.split(":").map(Number);
    const scale = size / Math.max(width, height);
    return <span className="mtdada-collage-aspect-outline" aria-hidden style={{ width: width * scale, height: height * scale }} />;
}

function CollageSlider({ label, value, max, disabled, onChange }: { label: string; value: number; max: number; disabled?: boolean; onChange: (value: number) => void }) {
    return (
        <div className="mtdada-collage-control">
            <div>
                <span>{label}</span>
                <output>{value} px</output>
            </div>
            <Slider ariaLabelForHandle={label} min={0} max={max} value={value} disabled={disabled} tooltip={{ open: false }} onChange={onChange} />
        </div>
    );
}

function shuffleCollageSources(ids: string[]) {
    const shuffled = [...ids];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

export function MtdadaCollageDialog({ config, sources, canSave, onChange, onClose, onSave }: MtdadaCollageDialogProps) {
    const { t } = useTranslation();
    const previewRef = useRef<HTMLCanvasElement>(null);
    const dragRef = useRef<SlotDrag | null>(null);
    const [previewArea, setPreviewArea] = useState<HTMLDivElement | null>(null);
    const [activeIndex, setActiveIndex] = useState(0);
    const [editMode, setEditMode] = useState<"layout" | "aspect">("layout");
    const [swap, setSwap] = useState<SlotSwap>();
    const [expandedPreview, setExpandedPreview] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [loaded, setLoaded] = useState<{ sources: MtdadaNodeData[]; attempt: number; images: ReadonlyMap<string, MtdadaCollageImage>; failed: number }>();
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState("");
    const sourceIds = useMemo(() => sources.map((node) => node.id), [sources]);
    const currentLoad = loaded?.sources === sources && loaded.attempt === loadAttempt ? loaded : undefined;
    const images = currentLoad?.images ?? NO_IMAGES;
    const loading = !currentLoad && sources.length > 0;
    const plan = useMemo(() => planMtdadaCollage(config, images, sources.length), [config, images, sources.length]);
    const layoutOptions = orderCollageLayouts(sourceIds.length);
    const index = Math.min(activeIndex, plan.rects.length - 1);
    const slot = config.slots[index];
    const visibleSlots = config.slots.slice(0, plan.rects.length);
    const placed = visibleSlots.filter(({ sourceNodeId }) => sourceNodeId && images.has(sourceNodeId)).length;
    const assigned = visibleSlots.filter(({ sourceNodeId }) => sourceNodeId).length;
    const ratio = plan.size.width / plan.size.height;
    const longStitch = isStitchLayout(config.layoutId) && (ratio > 3 || ratio < 1 / 3);
    const scrollAxis = longStitch && expandedPreview ? (ratio < 1 ? "vertical" : "horizontal") : undefined;
    const boardWidth = scrollAxis === "vertical" ? "min(100%, 260px)" : scrollAxis === "horizontal" ? `${260 * ratio}px` : `min(100%, calc(var(--mtdada-collage-preview-height) * ${ratio}))`;
    const previewScale = (scrollAxis ? 2400 : 880) / Math.max(plan.size.width, plan.size.height);
    const previewWidth = Math.max(1, Math.round(plan.size.width * previewScale));
    const previewHeight = Math.max(1, Math.round(plan.size.height * previewScale));

    useEffect(() => {
        const controller = new AbortController();
        const releases: Array<() => void> = [];
        void Promise.all(
            sources.map(async (node) => {
                try {
                    const prepared = await resolveProcessableImageSource(node);
                    if (controller.signal.aborted) {
                        prepared.release();
                        return null;
                    }
                    releases.push(prepared.release);
                    const picture = await loadRasterImage(prepared.url, controller.signal);
                    return [node.id, { picture, width: picture.naturalWidth, height: picture.naturalHeight }] as const;
                } catch {
                    return null;
                }
            }),
        ).then((entries) => {
            if (controller.signal.aborted) return;
            const images = new Map(entries.filter((entry) => entry !== null));
            setLoaded({ sources, attempt: loadAttempt, images, failed: sources.length - images.size });
        });
        return () => {
            controller.abort();
            releases.forEach((release) => release());
        };
    }, [sources, loadAttempt]);

    useEffect(() => {
        const context = previewRef.current?.getContext("2d");
        if (!context) return;
        context.setTransform(previewWidth / plan.size.width, 0, 0, previewHeight / plan.size.height, 0, 0);
        drawMtdadaCollage(context, config, plan, images);
    }, [config, plan, images, previewWidth, previewHeight]);

    const update = (next: MtdadaCollageConfig) => {
        if (saveError) setSaveError("");
        onChange(next);
    };
    const setSlot = (slotIndex: number, next: MtdadaCollageSlot) => {
        update({ ...config, slots: config.slots.map((current, i) => (i === slotIndex ? next : current)) });
    };
    const zoomSlotWithWheel = useEffectEvent((event: WheelEvent) => {
        const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.mtdada-collage-slot[data-filled="true"]') : null;
        if (!target || saving || !event.deltaY) return;

        event.preventDefault();
        event.stopPropagation();
        const slotIndex = Number(target.dataset.slotIndex);
        const { left, top, width, height } = target.getBoundingClientRect();
        const steps = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY / 100 : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY / 3 : Math.sign(event.deltaY);
        const next = zoomCollageSlot(config.slots[slotIndex], 1.1 ** -steps, (event.clientX - left) / width, (event.clientY - top) / height);
        setActiveIndex(slotIndex);
        setSlot(slotIndex, next);
    });
    useEffect(() => {
        if (!previewArea) return;
        const handleWheel = (event: WheelEvent) => zoomSlotWithWheel(event);
        previewArea.addEventListener("wheel", handleWheel, { passive: false });
        return () => previewArea.removeEventListener("wheel", handleWheel);
    }, [previewArea]);

    const fillSlots = (ids: string[]) => {
        setActiveIndex(0);
        setSwap(undefined);
        const existing = new Map(config.slots.map((slot) => [slot.sourceNodeId, slot]));
        const slots = ids.map((id) => existing.get(id) ?? createCollageSlot(id));
        update(reconcileCollageSlots({ ...config, slots }, ids));
    };
    const chooseLayout = (id: CollageLayoutId) => {
        setActiveIndex(0);
        setSwap(undefined);
        setExpandedPreview(false);
        update(reconcileCollageSlots(config, sourceIds, id));
    };
    const resizeCustomGrid = (axis: keyof MtdadaCollageConfig["customGrid"], value: number | null) => {
        if (value === null) return;
        setSwap(undefined);
        update(reconcileCollageSlots({ ...config, customGrid: { ...config.customGrid, [axis]: value } }, sourceIds));
    };
    const completeSwap = (from: number, to: number) => {
        setSwap(undefined);
        if (from === to) return;
        const slots = [...config.slots];
        [slots[from], slots[to]] = [slots[to], slots[from]];
        setActiveIndex(to);
        update({ ...config, slots });
    };
    const selectSlot = (i: number) => {
        if (swap) completeSwap(swap.source, i);
        else setActiveIndex(i);
    };
    const startSwap = (event: DragEvent<HTMLButtonElement>, i: number) => {
        event.stopPropagation();
        event.dataTransfer.setData("application/x-mtdada-collage-slot", String(i));
        event.dataTransfer.effectAllowed = "move";
        setActiveIndex(i);
        setSwap({ source: i, dragging: true });
    };
    const dragAcrossSlot = (event: DragEvent<HTMLDivElement>, i: number) => {
        if (!swap?.dragging) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        if (swap.target !== i) setSwap({ ...swap, target: i });
    };
    const startDrag = (event: PointerEvent<HTMLButtonElement>, slotIndex: number) => {
        if (event.button !== 0 || saving || swap) return;
        setActiveIndex(slotIndex);
        const current = config.slots[slotIndex];
        if (!current?.sourceNodeId || !images.has(current.sourceNodeId)) return;
        const { width, height } = event.currentTarget.getBoundingClientRect();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { index: slotIndex, pointerId: event.pointerId, x: event.clientX, y: event.clientY, width, height, offsetX: current.offsetX, offsetY: current.offsetY };
    };
    const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
        const drag = dragRef.current;
        if (!drag || event.pointerId !== drag.pointerId) return;
        const current = config.slots[drag.index];
        setSlot(drag.index, {
            ...current,
            offsetX: clampCollageOffset(drag.offsetX + (event.clientX - drag.x) / drag.width),
            offsetY: clampCollageOffset(drag.offsetY + (event.clientY - drag.y) / drag.height),
        });
    };
    const stopDrag = () => {
        dragRef.current = null;
    };

    async function save() {
        setSaving(true);
        setSaveError("");
        try {
            const output = document.createElement("canvas");
            output.width = plan.size.width;
            output.height = plan.size.height;
            const context = output.getContext("2d");
            if (!context) throw new Error(t("mtdadaPage.imageCollage.contextUnavailable"));
            drawMtdadaCollage(context, config, plan, images);
            const blob = await new Promise<Blob>((resolve, reject) => {
                output.toBlob((result) => (result ? resolve(result) : reject(new Error(t("mtdadaPage.imageCollage.exportFailed")))), "image/png");
            });
            await onSave(config, blob, plan.size);
        } catch (error) {
            setSaveError(error instanceof Error ? error.message : t("mtdadaPage.imageCollage.saveFailed"));
        } finally {
            setSaving(false);
        }
    }

    return (
        <AppModal
            open
            centered
            flush
            title={t("mtdadaPage.imageCollage.editorTitle")}
            width={1112}
            footer={null}
            styles={{ header: { padding: "16px 20px 10px", marginBottom: 0 } }}
            onCancel={onClose}
            closable={!saving}
            keyboard={!saving}
            mask={{ closable: false }}
        >
            <div className="mtdada-collage-editor" data-mtdada-no-zoom data-mtdada-wheel-scroll>
                <div className="mtdada-collage-body hide-scrollbar">
                    <div className="mtdada-collage-main">
                        <div className="mtdada-collage-stage" data-long-stitch={longStitch || undefined}>
                            {longStitch ? (
                                <Button className="mtdada-collage-preview-action" size="small" aria-pressed={expandedPreview} onClick={() => setExpandedPreview((current) => !current)}>
                                    {t(expandedPreview ? "mtdadaPage.imageCollage.showAll" : "mtdadaPage.imageCollage.zoomPreview")}
                                </Button>
                            ) : null}
                            <div
                                className="mtdada-collage-stage-viewport"
                                data-scroll-axis={scrollAxis}
                                tabIndex={scrollAxis ? 0 : undefined}
                                role={scrollAxis ? "region" : undefined}
                                aria-label={scrollAxis ? t("mtdadaPage.imageCollage.longPreview") : undefined}
                            >
                                <div ref={setPreviewArea} className="mtdada-collage-preview" data-transparent={config.background === "transparent" || undefined} style={{ aspectRatio: `${plan.size.width} / ${plan.size.height}`, width: boardWidth }}>
                                    <canvas ref={previewRef} width={previewWidth} height={previewHeight} aria-label={t("mtdadaPage.imageCollage.preview")} />
                                    {plan.rects.map((rect, i) => {
                                        const source = config.slots[i]?.sourceNodeId;
                                        const filled = Boolean(source && images.has(source));
                                        return (
                                            <div
                                                key={i}
                                                className="mtdada-collage-slot-boundary"
                                                style={rectStyle(rect, plan.size)}
                                                data-active={i === index || undefined}
                                                data-swap-target={(swap?.target === i && swap.source !== i) || undefined}
                                                onDragOver={(event) => dragAcrossSlot(event, i)}
                                                onDragLeave={(event) => {
                                                    if (swap?.target === i && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setSwap({ ...swap, target: undefined });
                                                }}
                                                onDrop={(event) => {
                                                    if (!swap?.dragging) return;
                                                    event.preventDefault();
                                                    event.stopPropagation();
                                                    completeSwap(swap.source, i);
                                                }}
                                            >
                                                <button
                                                    type="button"
                                                    className="mtdada-collage-slot"
                                                    style={{ borderRadius: `${(config.radius / rect.width) * 100}% / ${(config.radius / rect.height) * 100}%` }}
                                                    aria-label={t("mtdadaPage.imageCollage.slot", { index: i + 1 })}
                                                    aria-pressed={i === index}
                                                    data-filled={filled}
                                                    data-slot-index={i}
                                                    disabled={saving}
                                                    onClick={() => selectSlot(i)}
                                                    onPointerDown={(event) => startDrag(event, i)}
                                                    onPointerMove={moveDrag}
                                                    onLostPointerCapture={stopDrag}
                                                >
                                                    {filled ? null : <span>{i + 1}</span>}
                                                </button>
                                                {filled ? (
                                                    <button
                                                        type="button"
                                                        className="mtdada-collage-slot-handle"
                                                        aria-label={t("mtdadaPage.imageCollage.swapSlot", { index: i + 1 })}
                                                        title={t("mtdadaPage.imageCollage.dragToSwap")}
                                                        aria-pressed={swap?.source === i}
                                                        draggable={!saving}
                                                        disabled={saving}
                                                        onDragStart={(event) => startSwap(event, i)}
                                                        onDragEnd={() => setSwap(undefined)}
                                                        onClick={() => {
                                                            setActiveIndex(i);
                                                            setSwap(swap?.source === i ? undefined : { source: i, dragging: false });
                                                        }}
                                                    >
                                                        <GripVertical size={14} aria-hidden />
                                                    </button>
                                                ) : null}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                            {loading ? (
                                <span className="mtdada-collage-stage-status" role="status">
                                    {t("mtdadaPage.imageCollage.loading")}
                                </span>
                            ) : null}
                        </div>
                        <aside className="mtdada-collage-properties">
                            {slot ? (
                                <section className="mtdada-collage-property">
                                    <h3>
                                        {t("mtdadaPage.imageCollage.currentImage")} <span>{t("mtdadaPage.imageCollage.slot", { index: index + 1 })}</span>
                                    </h3>
                                    <p className="mtdada-collage-gesture">{t(swap && !swap.dragging ? "mtdadaPage.imageCollage.chooseSwapSlot" : "mtdadaPage.imageCollage.gesture")}</p>
                                    <Segmented<MtdadaCollageSlot["fit"]>
                                        block
                                        aria-label={t("mtdadaPage.imageCollage.fit")}
                                        value={slot.fit}
                                        options={[
                                            { value: "cover", label: t("mtdadaPage.imageCollage.cover") },
                                            { value: "contain", label: t("mtdadaPage.imageCollage.contain") },
                                        ]}
                                        disabled={saving || !slot.sourceNodeId}
                                        onChange={(value) => setSlot(index, createCollageSlot(slot.sourceNodeId, value))}
                                    />
                                </section>
                            ) : null}
                            <section className="mtdada-collage-property">
                                <h3>{t("mtdadaPage.imageCollage.appearance")}</h3>
                                <CollageSlider label={t("mtdadaPage.imageCollage.gap")} value={config.gap} max={COLLAGE_MAX_GAP} disabled={saving} onChange={(gap) => update({ ...config, gap })} />
                                <CollageSlider label={t("mtdadaPage.imageCollage.padding")} value={config.padding} max={COLLAGE_MAX_PADDING} disabled={saving} onChange={(padding) => update({ ...config, padding })} />
                                <CollageSlider label={t("mtdadaPage.imageCollage.radius")} value={config.radius} max={COLLAGE_MAX_RADIUS} disabled={saving} onChange={(radius) => update({ ...config, radius })} />
                                <div className="mtdada-collage-colors">
                                    <span>{t("mtdadaPage.imageCollage.background")}</span>
                                    {BACKGROUNDS.map(({ label, color }) => (
                                        <button
                                            key={color}
                                            type="button"
                                            aria-label={t(`mtdadaPage.imageCollage.colors.${label}`)}
                                            title={t(`mtdadaPage.imageCollage.colors.${label}`)}
                                            aria-pressed={config.background.toLowerCase() === color.toLowerCase()}
                                            data-transparent={color === "transparent" || undefined}
                                            disabled={saving}
                                            style={{ backgroundColor: color }}
                                            onClick={() => update({ ...config, background: color })}
                                        />
                                    ))}
                                </div>
                            </section>
                        </aside>
                    </div>
                    <section className="mtdada-collage-library">
                        <div className="mtdada-collage-edit-modes" role="group" aria-label={t("mtdadaPage.imageCollage.editMode")}>
                            <button type="button" aria-pressed={editMode === "layout"} onClick={() => setEditMode("layout")}>
                                {t("mtdadaPage.imageCollage.layout")}
                            </button>
                            <button type="button" aria-pressed={editMode === "aspect"} onClick={() => setEditMode("aspect")}>
                                {t("mtdadaPage.imageCollage.aspect")}
                            </button>
                        </div>
                        <div key={editMode} className="mtdada-collage-templates" role="group" aria-label={t(editMode === "layout" ? "mtdadaPage.imageCollage.layoutOptions" : "mtdadaPage.imageCollage.aspectOptions")}>
                            {editMode === "layout"
                                ? layoutOptions.map((id) => (
                                      <button key={id} type="button" aria-pressed={id === config.layoutId} disabled={saving} onClick={() => chooseLayout(id)}>
                                          <span className="mtdada-collage-template-preview" aria-hidden>
                                              {collageTemplateRects(id, THUMBNAIL_SIZE, 3, config.customGrid).map((rect, i) => (
                                                  <i key={i} style={rectStyle(rect, THUMBNAIL_SIZE)} />
                                              ))}
                                          </span>
                                          {t(`mtdadaPage.imageCollage.layouts.${id}`, { defaultValue: COLLAGE_LAYOUTS[id].label })}
                                      </button>
                                  ))
                                : COLLAGE_ASPECT_RATIOS.map((aspectRatio) => (
                                      <button key={aspectRatio} type="button" aria-pressed={aspectRatio === config.aspectRatio} disabled={saving} onClick={() => update({ ...config, aspectRatio })}>
                                          <span className="mtdada-collage-template-preview mtdada-collage-aspect-preview" aria-hidden>
                                              <CollageAspectIcon aspectRatio={aspectRatio} />
                                          </span>
                                          {aspectRatio === "auto" ? t("mtdadaPage.imageCollage.auto") : aspectRatio}
                                      </button>
                                  ))}
                        </div>
                        {editMode === "layout" && config.layoutId === "custom" ? (
                            <div className="mtdada-collage-custom-grid">
                                <label>
                                    {t("mtdadaPage.imageCollage.rows")}
                                    <InputNumber<number>
                                        size="small"
                                        aria-label={t("mtdadaPage.imageCollage.rows")}
                                        value={config.customGrid.rows}
                                        min={config.customGrid.columns === 1 ? 2 : 1}
                                        max={Math.floor(COLLAGE_MAX_IMAGES / config.customGrid.columns)}
                                        precision={0}
                                        disabled={saving}
                                        onChange={(value) => resizeCustomGrid("rows", value)}
                                    />
                                </label>
                                <label>
                                    {t("mtdadaPage.imageCollage.columns")}
                                    <InputNumber<number>
                                        size="small"
                                        aria-label={t("mtdadaPage.imageCollage.columns")}
                                        value={config.customGrid.columns}
                                        min={config.customGrid.rows === 1 ? 2 : 1}
                                        max={Math.floor(COLLAGE_MAX_IMAGES / config.customGrid.rows)}
                                        precision={0}
                                        disabled={saving}
                                        onChange={(value) => resizeCustomGrid("columns", value)}
                                    />
                                </label>
                            </div>
                        ) : null}
                        <div className="mtdada-collage-source-head">
                            <h3>{t("mtdadaPage.imageCollage.sources")}</h3>
                            <div className="mtdada-collage-source-actions">
                                <Button size="small" icon={<ListRestart size={14} />} disabled={!sources.length || saving} onClick={() => fillSlots(sourceIds)}>
                                    {t("mtdadaPage.imageCollage.autoFill")}
                                </Button>
                                <Button size="small" icon={<Shuffle size={14} />} disabled={sources.length < 2 || saving} onClick={() => fillSlots(shuffleCollageSources(sourceIds))}>
                                    {t("mtdadaPage.imageCollage.shuffleFill")}
                                </Button>
                            </div>
                        </div>
                        {sources.length ? (
                            <div className="mtdada-collage-source-strip">
                                {sources.map((source, i) => {
                                    const image = images.get(source.id);
                                    return (
                                        <button
                                            key={source.id}
                                            type="button"
                                            aria-label={t("mtdadaPage.imageCollage.useSource", { index: i + 1, title: source.title })}
                                            aria-pressed={slot?.sourceNodeId === source.id}
                                            title={source.title}
                                            disabled={!image || saving}
                                            onClick={() => setSlot(index, createCollageSlot(source.id, slot.fit))}
                                        >
                                            {image ? <img src={image.picture.src} alt="" draggable={false} /> : <span>{i + 1}</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <p>{t("mtdadaPage.imageCollage.noSources")}</p>
                        )}
                        {currentLoad?.failed ? (
                            <div className="mtdada-collage-notice" role="status">
                                {t("mtdadaPage.imageCollage.loadFailed", { count: currentLoad.failed })}
                                <Button type="link" size="small" disabled={saving} onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
                                    {t("mtdadaPage.imageCollage.retryLoad")}
                                </Button>
                            </div>
                        ) : null}
                    </section>
                </div>
                <div className="mtdada-collage-footer">
                    <div className="mtdada-collage-footer-status">
                        <span>
                            {plan.size.width} × {plan.size.height} px · PNG
                        </span>
                        {saveError ? (
                            <span className="mtdada-collage-error" role="alert">
                                {saveError}
                            </span>
                        ) : null}
                        {!canSave ? <span>{t("mtdadaPage.imageCollage.cannotUpload")}</span> : null}
                    </div>
                    <Button type="primary" loading={saving} disabled={!canSave || loading || sources.length < 2 || placed < 2 || placed !== assigned} onClick={() => void save()}>
                        {t("mtdadaPage.imageCollage.save")}
                    </Button>
                </div>
            </div>
        </AppModal>
    );
}

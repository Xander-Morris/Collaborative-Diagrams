package com.collabdiagrams.agent;

import java.awt.geom.Rectangle2D;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

import com.collabdiagrams.export.LabelSize;
import org.eclipse.elk.alg.layered.options.CycleBreakingStrategy;
import org.eclipse.elk.alg.layered.options.LayeredOptions;
import org.eclipse.elk.core.RecursiveGraphLayoutEngine;
import org.eclipse.elk.core.math.ElkPadding;
import org.eclipse.elk.core.math.KVector;
import org.eclipse.elk.core.options.CoreOptions;
import org.eclipse.elk.core.options.Direction;
import org.eclipse.elk.core.options.EdgeLabelPlacement;
import org.eclipse.elk.core.options.HierarchyHandling;
import org.eclipse.elk.core.options.SizeConstraint;
import org.eclipse.elk.core.util.BasicProgressMonitor;
import org.eclipse.elk.graph.ElkNode;
import org.eclipse.elk.graph.util.ElkGraphUtil;
import org.springframework.stereotype.Component;

/**
 * Decides where shapes go, because AIs are poor at coordinates. The Eclipse Layout Kernel puts them in layers, so that
 * arrows mostly point the same way and cross little.
 */
@Component
class Arranger {

	/** Between a new diagram and what is already on the board. */
	private static final double GAP = 120;

	private static final double PADDING_X = 24;

	private static final double PADDING_Y = 16;

	private static final double GROUP_PADDING = 28;

	/** Leaves room for the group's title. */
	private static final double GROUP_TOP = 52;

	private static final double CONNECTION_LABEL_PADDING = 16;

	/** As wide as text gets before it goes on to another line. */
	private static final double MAX_TEXT = 176;

	private static final double MAX_NOTE = 296;

	private final LabelSize labels;

	Arranger(LabelSize labels) {
		this.labels = labels;
	}

	record Size(double w, double h) {
	}

	/** Large enough for its text, and no smaller than people's own shapes start out. */
	Size size(String kind, String label) {
		var text = labels.measure(label, kind.equals("text") ? MAX_NOTE : MAX_TEXT);
		var w = Math.ceil(text.w() + PADDING_X) + 1;
		var h = text.h() + PADDING_Y;
		return switch (kind) {
			// Their corners are cut off, so the text needs a larger shape around it.
			case "diamond" -> new Size(Math.max(150, w * 1.6), Math.max(110, h * 2));
			case "ellipse" -> new Size(Math.max(140, w * 1.3), Math.max(100, h * 1.5));
			case "hexagon", "parallelogram" -> new Size(Math.max(160, w * 1.4), Math.max(80, h * 1.2));
			case "database" -> new Size(Math.max(120, w), Math.max(110, h * 1.5));
			case "sticky" -> new Size(Math.max(160, w), Math.max(160, h));
			case "text" -> new Size(Math.max(200, w), Math.max(40, h));
			default -> new Size(Math.max(160, w), Math.max(80, h));
		};
	}

	/**
	 * Places every shape and group of a diagram, by id. Groups surround their shapes, and nothing else overlaps, including
	 * what is already there.
	 *
	 * @param existing the area that is in use, or null when the board is empty
	 */
	Map<String, Rectangle2D> arrange(Diagram diagram, boolean sideways, Rectangle2D existing) {
		var root = ElkGraphUtil.createGraph();
		root.setProperty(CoreOptions.ALGORITHM, LayeredOptions.ALGORITHM_ID);
		root.setProperty(CoreOptions.HIERARCHY_HANDLING, HierarchyHandling.INCLUDE_CHILDREN);
		root.setProperty(CoreOptions.DIRECTION, sideways ? Direction.RIGHT : Direction.DOWN);
		root.setProperty(CoreOptions.PADDING, new ElkPadding(0));
		setUp(root);

		var nodes = new LinkedHashMap<String, ElkNode>();
		for (var group : diagram.groups()) {
			var node = ElkGraphUtil.createNode(root);
			node.setProperty(CoreOptions.PADDING,
					new ElkPadding(GROUP_TOP, GROUP_PADDING, GROUP_PADDING, GROUP_PADDING));
			node.setProperty(CoreOptions.NODE_SIZE_CONSTRAINTS, EnumSet.of(SizeConstraint.MINIMUM_SIZE));
			node.setProperty(CoreOptions.NODE_SIZE_MINIMUM,
					new KVector(labels.measure(group.label(), Double.MAX_VALUE).w() + 2 * PADDING_X, GROUP_TOP));
			setUp(node);
			nodes.put(group.id(), node);
		}
		var groupOf = new HashMap<String, String>();
		for (var shape : diagram.shapes()) {
			var node = ElkGraphUtil.createNode(shape.group() == null ? root : nodes.get(shape.group()));
			var size = size(shape.kind(), shape.label());
			node.setDimensions(size.w(), size.h());
			nodes.put(shape.id(), node);
			groupOf.put(shape.id(), shape.group());
		}
		for (var connection : diagram.connections()) {
			var from = nodes.get(connection.from());
			var to = nodes.get(connection.to());
			// What is already on the board stays where it is. A group already surrounds its shapes.
			if (from == null || to == null || connection.to().equals(groupOf.get(connection.from()))
					|| connection.from().equals(groupOf.get(connection.to()))) {
				continue;
			}
			var edge = ElkGraphUtil.createSimpleEdge(from, to);
			if (!connection.text().isEmpty()) {
				var size = labels.measure(connection.text(), MAX_TEXT);
				var label = ElkGraphUtil.createLabel(connection.text(), edge);
				label.setDimensions(size.w() + CONNECTION_LABEL_PADDING, size.h());
				label.setProperty(CoreOptions.EDGE_LABELS_PLACEMENT, EdgeLabelPlacement.CENTER);
			}
		}
		new RecursiveGraphLayoutEngine().layout(root, new BasicProgressMonitor());

		var origin = origin(existing);
		var places = new LinkedHashMap<String, Rectangle2D>();
		nodes.forEach((id, node) -> {
			var x = origin.x + node.getX();
			var y = origin.y + node.getY();
			if (node.getParent() != root) {
				x += node.getParent().getX();
				y += node.getParent().getY();
			}
			places.put(id, new Rectangle2D.Double(Math.round(x), Math.round(y), Math.ceil(node.getWidth()),
					Math.ceil(node.getHeight())));
		});
		return places;
	}

	private static void setUp(ElkNode graph) {
		// A loop starts with the shape that comes first, as in the source, and only its last arrow points back.
		graph.setProperty(LayeredOptions.CYCLE_BREAKING_STRATEGY, CycleBreakingStrategy.DEPTH_FIRST);
		graph.setProperty(CoreOptions.SPACING_NODE_NODE, 48.0);
		graph.setProperty(LayeredOptions.SPACING_NODE_NODE_BETWEEN_LAYERS, 72.0);
		graph.setProperty(CoreOptions.SPACING_COMPONENT_COMPONENT, 72.0);
	}

	/** Where a new diagram's top left corner goes: beside or below the rest, whichever keeps the board compact. */
	private static KVector origin(Rectangle2D existing) {
		if (existing == null) {
			// Clear of the toolbar on a board that was just opened.
			return new KVector(GAP, GAP);
		}
		return existing.getWidth() > existing.getHeight() ? new KVector(existing.getX(), existing.getMaxY() + GAP)
				: new KVector(existing.getMaxX() + GAP, existing.getY());
	}
}

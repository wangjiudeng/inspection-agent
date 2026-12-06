/**
 * 缺陷字典与判定标准。
 *
 * 这里的东西全部是代码里的常量，不是模型生成的。
 * 改标准 = 改这个文件 + 过一遍测试，不许在报告里临时"觉得这次算严重"。
 */

export type Unit = "percent" | "meter" | "boolean";

export interface DefectSpec {
  /** 中文名 */
  title: string;
  /** value 的单位 */
  unit: Unit;
  /** 定级阈值，从高到低匹配，先命中的算数 */
  bands: { min: number; severity: "严重" | "一般" | "观察"; action: string }[];
  /** 一条人话的定级依据模板，{v} 换成实测值 */
  basis: string;
}

export const DEFECTS: Record<string, DefectSpec> = {
  insulator_broken: {
    title: "绝缘子破损",
    unit: "percent",
    bands: [
      { min: 30, severity: "严重", action: "一周内安排停电更换" },
      { min: 10, severity: "一般", action: "纳入下次检修计划更换" },
      { min: 0, severity: "观察", action: "下次巡检重点复查" },
    ],
    basis: "破损面积 {v}%",
  },
  insulator_shattered: {
    title: "绝缘子自爆",
    unit: "boolean",
    bands: [{ min: 1, severity: "严重", action: "立即安排更换，更换前降负荷运行" }],
    basis: "伞裙自爆 {v} 片",
  },
  foreign_object: {
    title: "异物搭挂",
    unit: "percent",
    bands: [
      { min: 5, severity: "严重", action: "24 小时内带电清除" },
      { min: 0.1, severity: "一般", action: "一周内清除" },
    ],
    basis: "异物覆盖 {v}%",
  },
  tree_hazard: {
    title: "树障",
    unit: "meter",
    bands: [
      { min: 0, severity: "严重", action: "立即修剪至安全距离以上" },
      { min: 1, severity: "一般", action: "一个月内修剪" },
    ],
    basis: "净空距离 {v} 米",
  },
  pin_missing: {
    title: "销钉缺失",
    unit: "boolean",
    bands: [{ min: 1, severity: "一般", action: "下次检修补装" }],
    basis: "缺失 {v} 处",
  },
  rust: {
    title: "金具锈蚀",
    unit: "percent",
    bands: [
      { min: 50, severity: "一般", action: "一年内更换" },
      { min: 0, severity: "观察", action: "下次巡检复查" },
    ],
    basis: "锈蚀面积 {v}%",
  },
  foundation_damage: {
    title: "基础护坡破损",
    unit: "percent",
    bands: [
      { min: 30, severity: "严重", action: "雨季前完成修复" },
      { min: 0, severity: "一般", action: "纳入年度大修" },
    ],
    basis: "破损面积 {v}%",
  },
};

/**
 * 安全距离标准（米）。树障类缺陷低于此值即判严重。
 * 数值来源于架空线路运行规程，按电压等级分档。
 */
export const SAFE_DISTANCE: Record<string, number> = {
  "10kV": 1.5,
  "35kV": 3.0,
  "110kV": 4.0,
  "220kV": 4.5,
  "500kV": 7.0,
};

/** 置信度低于此值不进正式结论，转"存疑"交人看。 */
export const MIN_CONFIDENCE = 0.6;

/** 同塔同部位同缺陷，这个天数内再次出现算"延续"，不重复计数。 */
export const REPEAT_WINDOW_DAYS = 30;

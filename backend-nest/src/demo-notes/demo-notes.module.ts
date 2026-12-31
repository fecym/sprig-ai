import { Module } from '@nestjs/common';
import { DemoNoteController } from './demo-note.controller';
import { DemoNoteService } from './demo-note.service';

/**
 * 示例记录模块。
 *
 * Module 负责把同一功能的 Controller 和 Service 组装在一起：
 * - controllers 声明 HTTP 入口；
 * - providers 注册可被依赖注入的 Service；
 * - DatabaseModule 是全局模块，因此这里可以直接注入 Drizzle。
 *
 * 后续正式模块都按这个结构创建，再由 AppModule 导入。
 */
@Module({
  controllers: [DemoNoteController],
  providers: [DemoNoteService],
})
export class DemoNotesModule {}

-- Bộ phận không có Tổ trưởng/Trưởng phòng: đơn đang chờ cấp 1 chuyển sang HR.
-- Runtime migration tương ứng nằm trong api/src/migrate.ts vì CI chỉ deploy Worker.
UPDATE leave_requests
SET status = 'approved_l1', current_step = 2
WHERE status = 'pending'
  AND (
    SELECT COALESCE(
      (
        SELECT direct_manager.id FROM employees direct_manager
        WHERE direct_manager.id = e.manager_employee_id
          AND direct_manager.department_id = e.department_id
          AND direct_manager.status = 'Đang làm việc'
          AND (
            direct_manager.position LIKE '%Tổ trưởng%'
            OR direct_manager.level LIKE '%Tổ trưởng%'
            OR direct_manager.position LIKE '%Trưởng phòng%'
            OR direct_manager.level LIKE '%Trưởng phòng%'
          )
        LIMIT 1
      ),
      (
        SELECT team_lead.id FROM employees team_lead
        WHERE team_lead.department_id = e.department_id
          AND team_lead.status = 'Đang làm việc'
          AND (team_lead.position LIKE '%Tổ trưởng%' OR team_lead.level LIKE '%Tổ trưởng%')
        ORDER BY team_lead.id LIMIT 1
      ),
      (
        SELECT configured_head.id FROM employees configured_head
        WHERE configured_head.id = d.head_employee_id
          AND configured_head.department_id = e.department_id
          AND configured_head.status = 'Đang làm việc'
        LIMIT 1
      ),
      (
        SELECT department_head.id FROM employees department_head
        WHERE department_head.department_id = e.department_id
          AND department_head.status = 'Đang làm việc'
          AND (department_head.position LIKE '%Trưởng phòng%' OR department_head.level LIKE '%Trưởng phòng%')
        ORDER BY department_head.id LIMIT 1
      )
    )
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.id = leave_requests.employee_id
  ) IS NULL;
